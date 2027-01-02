use std::time::Duration;

use bollard::{
    Docker,
    exec::{StartExecOptions, StartExecResults},
    models::ExecConfig,
};
use futures_util::{StreamExt, pin_mut};
use nix::{
    sys::signal::{Signal, kill},
    unistd::Pid,
};
use tokio::{
    io::AsyncWriteExt, net::TcpStream, sync::mpsc::UnboundedSender, task::JoinSet, time::timeout,
};
use tokio_postgres::{Client, Config, NoTls, SimpleQueryMessage};

use crate::{
    Result,
    containers::{get_address, get_name},
    protocol::{ProtocolReportResultsItem as Answer, Query, QueryEngine, Report, Workload},
};

const MAX_ROWS: i64 = 1_000;
const MAX_BYTES: usize = 4_000_000;
const TIMEOUT: Duration = Duration::from_secs(30);
const CLEANUP_TIMEOUT: Duration = Duration::from_secs(35);

fn describe(error: &tokio_postgres::Error) -> String {
    let Some(error) = error.as_db_error() else {
        return match error.to_string().as_str() {
            "unexpected message from server" => "COPY doesn’t work here. Use INSERT.".into(),
            other => other.into(),
        };
    };
    [Some(error.message()), error.detail(), error.hint()]
        .into_iter()
        .flatten()
        .collect::<Vec<_>>()
        .join("\n")
}

fn describe_change(changed: u64) -> String {
    match changed {
        0 => "Done. No rows changed".into(),
        1 => "Done. 1 row changed".into(),
        _ => format!("Done. {changed} rows changed"),
    }
}

fn get_variable<'a>(workload: &'a Workload, name: &str) -> Result<&'a str> {
    let value = workload.environment.get(name);
    Ok(value.ok_or("This database has no password")?)
}

async fn connect(docker: &Docker, workload: &Workload) -> Result<(Client, JoinSet<()>)> {
    let container = docker.inspect_container(&get_name(workload), None).await?;
    let address = get_address(workload, &container).ok_or("The database isn’t running")?;
    let stream = TcpStream::connect(address).await?;
    let (client, connection) = Config::new()
        .user("postgres")
        .password(get_variable(workload, "POSTGRES_PASSWORD")?)
        .dbname("postgres")
        .application_name("folium")
        .options(format!(
            "-c statement_timeout={} -c client_connection_check_interval=1000",
            CLEANUP_TIMEOUT.as_millis()
        ))
        .connect_raw(stream, NoTls)
        .await?;
    let mut connected = JoinSet::new();
    connected.spawn(async {
        let _ = connection.await;
    });
    Ok((client, connected))
}

async fn read_answers(client: &Client, text: &str) -> Result<Vec<Answer>> {
    let messages = client.simple_query_raw(text).await;
    let messages = messages.map_err(|error| describe(&error))?;
    pin_mut!(messages);
    let mut answers = Vec::new();
    let mut table = None;
    let mut size = 0;
    while let Some(message) = messages.next().await {
        match message.map_err(|error| describe(&error))? {
            SimpleQueryMessage::RowDescription(columns) => {
                let columns = columns.iter().map(|column| column.name().into()).collect();
                table = Some((columns, Vec::new(), 0));
            }
            SimpleQueryMessage::Row(row) => {
                let Some((_, rows, count)) = &mut table else {
                    continue;
                };
                *count += 1;
                if *count > MAX_ROWS {
                    continue;
                }
                let cells = (0..row.len()).map(|index| row.get(index).map(String::from));
                let cells: Vec<Option<String>> = cells.collect();
                size += cells.iter().flatten().map(String::len).sum::<usize>();
                if size > MAX_BYTES {
                    return Err("That’s too much to show. Pick fewer rows or columns.".into());
                }
                rows.push(cells);
            }
            SimpleQueryMessage::CommandComplete(changed) => answers.push(match table.take() {
                Some((columns, rows, row_count)) => Answer::Table {
                    columns,
                    rows,
                    row_count,
                },
                None => Answer::Text {
                    text: describe_change(changed),
                },
            }),
            _ => {}
        }
    }
    Ok(answers)
}

async fn query_postgres(docker: &Docker, workload: &Workload, text: &str) -> Result<Vec<Answer>> {
    let (client, _connected) = connect(docker, workload).await?;
    let answers = read_answers(&client, text).await?;
    let is_transaction_open = client.simple_query("savepoint folium").await.is_ok();
    if is_transaction_open {
        return Err(
            "This left a transaction open, so nothing was saved. Run it together with its commit."
                .into(),
        );
    }
    Ok(answers)
}

async fn stop_exec(docker: Docker, id: String) {
    let Ok(exec) = docker.inspect_exec(&id).await else {
        return;
    };
    let pid = exec.pid.and_then(|pid| i32::try_from(pid).ok());
    if let (Some(true), Some(pid @ 2..)) = (exec.running, pid) {
        let _ = kill(Pid::from_raw(pid), Signal::SIGTERM);
    }
}

struct StopOnDrop(Docker, String);

impl Drop for StopOnDrop {
    fn drop(&mut self) {
        tokio::spawn(stop_exec(self.0.clone(), self.1.clone()));
    }
}

async fn query_redis(docker: &Docker, workload: &Workload, text: &str) -> Result<Vec<Answer>> {
    let password = get_variable(workload, "REDIS_PASSWORD")?;
    let seconds = CLEANUP_TIMEOUT.as_secs().to_string();
    let command = ["timeout", &seconds, "redis-cli", "--no-raw"];
    let exec = ExecConfig {
        attach_stdin: Some(true),
        attach_stdout: Some(true),
        attach_stderr: Some(true),
        env: Some(vec![format!("REDISCLI_AUTH={password}")]),
        cmd: Some(command.map(String::from).to_vec()),
        ..Default::default()
    };
    let id = docker.create_exec(&get_name(workload), exec).await?.id;
    let _stopping = StopOnDrop(docker.clone(), id.clone());
    let started = docker.start_exec(&id, None::<StartExecOptions>).await?;
    let StartExecResults::Attached {
        mut output,
        mut input,
    } = started
    else {
        return Err("Redis didn’t take the command".into());
    };
    input.write_all(format!("{text}\n").as_bytes()).await?;
    input.shutdown().await?;
    let mut answer = Vec::new();
    while let Some(part) = output.next().await {
        answer.extend(part?.into_bytes());
        if answer.len() > MAX_BYTES {
            return Err("That’s too much to show. Ask for fewer keys.".into());
        }
    }
    let text = String::from_utf8_lossy(&answer).trim_end().into();
    Ok(vec![Answer::Text { text }])
}

pub async fn run(
    docker: Docker,
    query: Query,
    workload: Option<Workload>,
    reports: UnboundedSender<Report>,
) {
    let answering = async {
        let workload = workload.ok_or("The database isn’t running")?;
        match query.engine {
            QueryEngine::Postgres => query_postgres(&docker, &workload, &query.text).await,
            QueryEngine::Redis => query_redis(&docker, &workload, &query.text).await,
        }
    };
    let answer = timeout(TIMEOUT, answering).await;
    let answer = answer.unwrap_or_else(|_| Err("It took more than 30 seconds.".into()));
    let _ = reports.send(match answer {
        Ok(results) => Report::QueryDone {
            query_id: query.id,
            results,
        },
        Err(error) => Report::QueryFailed {
            query_id: query.id,
            error: error.to_string(),
        },
    });
}
