use std::{
    ffi::OsStr,
    io::{self, ErrorKind, Read, Write},
    os::unix::fs::{PermissionsExt, fchown},
    path::{Path, PathBuf},
    sync::atomic::{AtomicU64, Ordering},
};

use base64::{Engine, prelude::BASE64_STANDARD};
use bollard::{Docker, models::VolumeCreateRequest};
use cap_std::{
    ambient_authority,
    fs::{Dir, MetadataExt, OpenOptions, OpenOptionsExt},
};
use nix::libc::O_NONBLOCK;

use crate::{
    Result,
    protocol::{FileAction, FileResult, VolumeFile},
};

pub const MAX_FILE_BYTES: u64 = 10 * 1024 * 1024;
const MAX_LISTED_FILES: usize = 1_000;

pub fn get_name(service_id: &str) -> String {
    format!("folium-{service_id}")
}

pub async fn find_folder(docker: &Docker, service_id: &str) -> Result<PathBuf> {
    let volume = docker
        .create_volume(VolumeCreateRequest {
            name: Some(get_name(service_id)),
            ..Default::default()
        })
        .await?;
    Ok(volume.mountpoint.into())
}

fn open_folder(folder: &Path) -> Result<Dir> {
    Ok(Dir::open_ambient_dir(folder, ambient_authority())?)
}

pub fn has_file(folder: &Path, name: &str) -> Result<bool> {
    match open_folder(folder)?.symlink_metadata(name) {
        Ok(metadata) if metadata.is_file() => Ok(true),
        Ok(_) => Err(format!("{name} in its volume isn’t a file.").into()),
        Err(error) if error.kind() == ErrorKind::NotFound => Ok(false),
        Err(error) => Err(error.into()),
    }
}

pub struct Access {
    pub uid: u32,
    pub gid: u32,
    pub mode: u32,
}

pub fn create_file(folder: &Path, name: &str, content: &[u8], access: &Access) -> Result<()> {
    Ok(replace(
        &open_folder(folder)?,
        name.as_ref(),
        content,
        access,
    )?)
}

fn replace(folder: &Dir, name: &OsStr, content: &[u8], access: &Access) -> io::Result<()> {
    static WRITES: AtomicU64 = AtomicU64::new(0);
    let write = WRITES.fetch_add(1, Ordering::Relaxed);
    let next = format!(".{}.folium-{write}", name.to_string_lossy());
    let _ = folder.remove_file(&next);
    let options = OpenOptions::new().write(true).create_new(true).clone();
    let replaced = (|| {
        let mut file = folder.open_with(&next, &options)?.into_std();
        file.write_all(content)?;
        fchown(&file, Some(access.uid), Some(access.gid))?;
        file.set_permissions(PermissionsExt::from_mode(access.mode & 0o7777))?;
        file.sync_all()?;
        folder.rename(&next, folder, name)
    })();
    if replaced.is_err() {
        let _ = folder.remove_file(&next);
    }
    replaced
}

fn list_folder(root: &Dir, folder: &str) -> Result<Vec<VolumeFile>> {
    let opened = if folder.is_empty() {
        root.try_clone()
    } else {
        root.open_dir(folder)
    };
    let Ok(opened) = opened else {
        return Ok(Vec::new());
    };
    let mut files = Vec::new();
    for entry in opened.entries()? {
        let entry = entry?;
        let Ok(name) = entry.file_name().into_string() else {
            continue;
        };
        let metadata = opened.metadata(&name).or_else(|_| entry.metadata());
        let Ok(metadata) = metadata else {
            continue;
        };
        files.push(VolumeFile {
            path: if folder.is_empty() {
                name
            } else {
                format!("{folder}/{name}")
            },
            is_folder: metadata.is_dir(),
            size: metadata.len() as i64,
        });
    }
    files.sort_by(|a, b| (!a.is_folder, &a.path).cmp(&(!b.is_folder, &b.path)));
    files.truncate(MAX_LISTED_FILES);
    Ok(files)
}

fn read(root: &Dir, path: &str) -> Result<Vec<u8>> {
    let file = root.open_with(path, OpenOptions::new().read(true).custom_flags(O_NONBLOCK))?;
    if !file.metadata()?.is_file() {
        return Err("That isn’t a file.".into());
    }
    let mut content = Vec::new();
    file.take(MAX_FILE_BYTES + 1).read_to_end(&mut content)?;
    if content.len() as u64 > MAX_FILE_BYTES {
        return Err("It’s bigger than 10 MB, so copy it from the server instead.".into());
    }
    Ok(content)
}

fn ensure_parent(root: &Dir, path: &Path) -> Result<Dir> {
    let mut parent = root.try_clone()?;
    for part in path.parent().into_iter().flatten() {
        let next = match parent.open_dir(part) {
            Err(error) if error.kind() == ErrorKind::NotFound => {
                parent.create_dir(part)?;
                let owner = parent.dir_metadata()?;
                let created = parent.open_dir(part)?;
                fchown(&created, Some(owner.uid()), Some(owner.gid()))?;
                created
            }
            opened => opened?,
        };
        parent = next;
    }
    Ok(parent)
}

fn write(root: &Dir, path: &Path, content: &[u8], is_new: bool) -> Result<()> {
    let found = root.canonicalize(path).unwrap_or(path.into());
    let folder = ensure_parent(root, &found)?;
    let name = found.file_name().ok_or("That isn’t a file name.")?;
    let existing = folder.metadata(name).ok();
    if existing
        .as_ref()
        .is_some_and(|existing| !existing.is_file())
    {
        return Err("There’s already a folder with that name.".into());
    }
    if is_new && existing.is_some() {
        return Err("There’s already a file with that name.".into());
    }
    let access = match existing {
        Some(existing) => Access {
            uid: existing.uid(),
            gid: existing.gid(),
            mode: existing.mode(),
        },
        None => {
            let owner = folder.dir_metadata()?;
            Access {
                uid: owner.uid(),
                gid: owner.gid(),
                mode: 0o644,
            }
        }
    };
    Ok(replace(&folder, name, content, &access)?)
}

fn delete(root: &Dir, path: &str) -> Result<()> {
    if root.symlink_metadata(path)?.is_dir() {
        root.remove_dir(path)?;
    } else {
        root.remove_file(path)?;
    }
    Ok(())
}

fn apply(folder: &Path, action: FileAction) -> Result<FileResult> {
    let root = open_folder(folder)?;
    Ok(match action {
        FileAction::List { folders } => {
            let listed: Result<Vec<_>> = folders
                .iter()
                .map(|folder| list_folder(&root, folder))
                .collect();
            FileResult::Listed {
                files: listed?.into_iter().flatten().collect(),
            }
        }
        FileAction::Read { path } => match read(&root, &path) {
            Err(error) if is_missing(error.as_ref()) => FileResult::Missing {},
            content => FileResult::Content {
                content: BASE64_STANDARD.encode(content?),
            },
        },
        FileAction::Write {
            path,
            content,
            is_new,
        } => {
            let content = BASE64_STANDARD.decode(content)?;
            write(&root, Path::new(&path), &content, is_new)?;
            FileResult::Done {}
        }
        FileAction::Delete { path } => {
            delete(&root, &path)?;
            FileResult::Done {}
        }
    })
}

type AnyError = dyn std::error::Error + Send + Sync + 'static;

fn get_kind(error: &AnyError) -> Option<ErrorKind> {
    error.downcast_ref::<io::Error>().map(io::Error::kind)
}

fn is_missing(error: &AnyError) -> bool {
    get_kind(error) == Some(ErrorKind::NotFound)
}

fn explain(error: &AnyError) -> String {
    match get_kind(error) {
        Some(ErrorKind::NotFound) => "That file isn’t there anymore.".into(),
        Some(ErrorKind::PermissionDenied) => "That leads outside the volume.".into(),
        Some(ErrorKind::DirectoryNotEmpty) => "Delete the files in that folder first.".into(),
        Some(ErrorKind::StorageFull) => "The server’s disk is full.".into(),
        _ => error.to_string(),
    }
}

pub fn answer(folder: &Path, action: FileAction) -> FileResult {
    apply(folder, action).unwrap_or_else(|error| FileResult::Failed {
        error: explain(error.as_ref()),
    })
}
