use std::{collections::VecDeque, time::Duration};

use bollard::{Docker, query_parameters::LogsOptionsBuilder};
use futures_util::StreamExt;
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

fn parse(line: &str) -> Option<Line> {
    let (at, text) = line.trim_end().split_once(' ').unwrap_or((line, ""));
    (!at.is_empty()).then(|| Line {
        at: at.into(),
        text: text.chars().take(MAX_LENGTH).collect(),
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
    let options = LogsOptionsBuilder::new()
        .stdout(true)
        .stderr(true)
        .timestamps(true)
        .follow(true)
        .tail(&MAX_LINES.to_string())
        .build();
    let mut output = docker.logs(&get_name(workload), Some(options));
    let mut lines = VecDeque::new();
    let mut has_sent = false;
    let mut every = interval(Duration::from_millis(300));
    every.tick().await;
    loop {
        let is_done = tokio::select! {
            line = output.next() => match line {
                Some(line) => {
                    lines.extend(parse(&line?.to_string()));
                    if lines.len() > MAX_LINES {
                        lines.pop_front();
                    }
                    continue;
                }
                None => true,
            },
            _ = every.tick() => false,
        };
        if !has_sent || !lines.is_empty() {
            has_sent = true;
            reports.send(Report::AppLogs {
                deployment_id: workload.deployment_id.clone(),
                lines: lines.drain(..).collect(),
            })?;
        }
        if is_done {
            return Ok(());
        }
    }
}
