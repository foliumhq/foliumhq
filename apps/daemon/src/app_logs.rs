use std::{collections::VecDeque, time::Duration};

use bollard::{Docker, query_parameters::LogsOptionsBuilder};
use futures_util::{StreamExt, TryStreamExt};
use tokio::{
    sync::mpsc::UnboundedSender,
    time::{interval, sleep},
};

use crate::{
    Result,
    containers::get_name,
    protocol::{ProtocolReportLinesItem as Line, Report, Workload},
};

const MAX_LINES: usize = 200;
const MAX_LENGTH: usize = 2_000;

pub fn cut(text: &str) -> String {
    text.chars().take(MAX_LENGTH).collect()
}

fn parse(line: &str) -> Option<Line> {
    let line = line.trim_end();
    let (at, text) = line.split_once(' ').unwrap_or((line, ""));
    (!at.is_empty()).then(|| Line {
        at: at.into(),
        text: cut(text),
    })
}

pub async fn follow(docker: Docker, workload: Workload, reports: UnboundedSender<Report>) {
    loop {
        if let Err(error) = read(&docker, &workload, &reports).await {
            eprintln!("Couldn’t read the logs of {}: {error}", workload.name);
        }
        sleep(Duration::from_secs(2)).await;
    }
}

async fn read(
    docker: &Docker,
    workload: &Workload,
    reports: &UnboundedSender<Report>,
) -> Result<()> {
    let name = get_name(workload);
    let send = |lines: VecDeque<Line>| {
        reports.send(Report::AppLogs {
            deployment_id: workload.deployment_id.clone(),
            lines: lines.into(),
        })
    };
    let options = LogsOptionsBuilder::new()
        .stdout(true)
        .stderr(true)
        .timestamps(true)
        .tail(&MAX_LINES.to_string());

    let recent = docker.logs(&name, Some(options.clone().build()));
    let recent: Vec<_> = recent.try_collect().await?;
    send(
        recent
            .iter()
            .filter_map(|line| parse(&line.to_string()))
            .collect(),
    )?;

    let mut output = docker.logs(&name, Some(options.follow(true).build()));
    let mut lines = VecDeque::new();
    let mut every = interval(Duration::from_millis(300));
    loop {
        tokio::select! {
            line = output.next() => match line {
                Some(line) => {
                    lines.extend(parse(&line?.to_string()));
                    if lines.len() > MAX_LINES {
                        lines.pop_front();
                    }
                }
                None => {
                    send(lines)?;
                    return Ok(());
                }
            },
            _ = every.tick() => {
                if !lines.is_empty() {
                    send(std::mem::take(&mut lines))?;
                }
            }
        }
    }
}
