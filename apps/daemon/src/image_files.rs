use std::{collections::HashMap, io::Read, path::Path};

use bollard::{
    Docker,
    errors::Error,
    models::ContainerCreateBody,
    query_parameters::{
        CreateContainerOptions, DownloadFromContainerOptionsBuilder, ListContainersOptionsBuilder,
    },
};
use futures_util::TryStreamExt;
use tar::Archive;

use crate::{
    Result,
    containers::remove_container,
    protocol::Workload,
    volumes::{Access, MAX_FILE_BYTES},
};

const LABEL: &str = "folium.image-files";
const MAX_LINKS: u32 = 8;
const EMPTY: (Vec<u8>, Access) = (
    Vec::new(),
    Access {
        uid: 0,
        gid: 0,
        mode: 0o644,
    },
);

async fn download(docker: &Docker, container: &str, path: &str) -> Result<Option<Vec<u8>>> {
    let options = DownloadFromContainerOptionsBuilder::new()
        .path(path)
        .build();
    let mut download = docker.download_from_container(container, Some(options));
    let mut archive = Vec::new();
    loop {
        match download.try_next().await {
            Ok(Some(part)) => archive.extend_from_slice(&part),
            Ok(None) => return Ok(Some(archive)),
            Err(Error::DockerResponseServerError {
                status_code: 404, ..
            }) => return Ok(None),
            Err(error) => return Err(error.into()),
        }
        if archive.len() as u64 > MAX_FILE_BYTES * 2 {
            return Err(format!("{path} in the image is too big to keep as a file.").into());
        }
    }
}

async fn find(docker: &Docker, container: &str, path: &str) -> Result<(Vec<u8>, Access)> {
    let mut path = path.to_string();
    for _ in 0..MAX_LINKS {
        let Some(archive) = download(docker, container, &path).await? else {
            return Ok(EMPTY);
        };
        let mut archive = Archive::new(archive.as_slice());
        let Some(file) = archive.entries()?.next() else {
            return Ok(EMPTY);
        };
        let mut file = file?;
        if let Some(target) = file.link_name()? {
            let folder = Path::new(&path).parent().unwrap_or(Path::new("/"));
            path = folder.join(target).to_string_lossy().into();
            continue;
        }
        if !file.header().entry_type().is_file() {
            return Err(format!("{path} is a folder in the image. Keep it as a folder.").into());
        }
        let header = file.header();
        let access = Access {
            uid: header.uid()?.try_into()?,
            gid: header.gid()?.try_into()?,
            mode: header.mode()?,
        };
        let mut content = Vec::new();
        file.read_to_end(&mut content)?;
        return Ok((content, access));
    }
    Err(format!("{path} in the image links to itself.").into())
}

pub async fn remove_leftovers(docker: &Docker) -> Result<()> {
    let filters = HashMap::from([("label", vec![LABEL])]);
    let options = ListContainersOptionsBuilder::new()
        .all(true)
        .filters(&filters)
        .build();
    for container in docker.list_containers(Some(options)).await? {
        if let Some(id) = container.id {
            remove_container(docker, &id).await?;
        }
    }
    Ok(())
}

pub async fn read(docker: &Docker, workload: &Workload, path: &str) -> Result<(Vec<u8>, Access)> {
    let body = ContainerCreateBody {
        image: Some(workload.image.clone()),
        entrypoint: Some(vec!["true".into()]),
        labels: Some(HashMap::from([(
            LABEL.into(),
            workload.deployment_id.clone(),
        )])),
        ..Default::default()
    };
    let options = None::<CreateContainerOptions>;
    let container = docker.create_container(options, body).await?.id;
    let found = find(docker, &container, path).await;
    remove_container(docker, &container).await?;
    found
}
