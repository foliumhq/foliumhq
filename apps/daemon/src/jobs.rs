use std::{collections::HashMap, time::Duration};

use bollard::{
    Docker,
    models::{ContainerCreateBody, ContainerStateStatusEnum as Status},
    query_parameters::{
        CreateContainerOptionsBuilder, ListContainersOptionsBuilder, RenameContainerOptionsBuilder,
        StopContainerOptionsBuilder,
    },
};
use tokio::{
    sync::{mpsc::UnboundedSender, watch::Receiver},
    time::sleep,
};

use crate::{
    Result,
    containers::{pull, read_logs, remove_container},
    gateway::{self, beside, is_ready, list_variables},
    protocol::{Job, ProtocolDesired, Report, Workload},
};

const JOB_LABEL: &str = "folium.job";
const INTERRUPTED: [i64; 4] = [2, 75, 137, 255];
const STOPPED: i64 = 143;
const GATEWAY_TRIES: u32 = 5;

fn get_job_name(job: &Job) -> String {
    format!("folium-job-{}", job.id)
}

enum Outcome {
    Done,
    Failed(String),
}

pub async fn run(docker: Docker, job: Job, workload: Workload, reports: UnboundedSender<Report>) {
    let outcome = loop {
        match finish(&docker, &job, &workload).await {
            Ok(outcome) => break outcome,
            Err(error) => eprintln!("Couldn’t follow {}: {error}", get_job_name(&job)),
        }
        sleep(Duration::from_secs(5)).await;
    };
    let job_id = job.id;
    let _ = reports.send(match outcome {
        Outcome::Done => Report::JobDone { job_id },
        Outcome::Failed(error) => Report::JobFailed { job_id, error },
    });
}

async fn finish(docker: &Docker, job: &Job, workload: &Workload) -> Result<Outcome> {
    let name = get_job_name(job);
    let previous = format!("{name}-previous");
    if docker.inspect_container(&name, None).await.is_err() {
        let has_run = docker.inspect_container(&previous, None).await.is_ok();
        if let Err(error) = create(docker, job, workload, &name).await {
            return if has_run || job.never_fails {
                Err(error)
            } else {
                Ok(Outcome::Failed(error.to_string()))
            };
        }
    }
    loop {
        let container = docker.inspect_container(&name, None).await?;
        let state = container.state.unwrap_or_default();
        match state.status {
            Some(Status::CREATED) => {
                docker.start_container(&name, None).await?;
            }
            Some(Status::EXITED) => {
                let exit_code = state.exit_code.ok_or("Docker didn’t say how it ended")?;
                if exit_code == 0 {
                    return Ok(Outcome::Done);
                }
                let is_stopped = exit_code == STOPPED && !job.is_cancelled;
                if !job.never_fails && !is_stopped && !INTERRUPTED.contains(&exit_code) {
                    return Ok(Outcome::Failed(find_reason(docker, &name).await?));
                }
                let _ = remove_container(docker, &previous).await;
                let options = RenameContainerOptionsBuilder::new().name(&previous).build();
                docker.rename_container(&name, options).await?;
                return Err(format!("It was interrupted with {exit_code}").into());
            }
            _ if job.is_cancelled => stop(docker, &name).await?,
            _ => {}
        }
        sleep(Duration::from_secs(1)).await;
    }
}

async fn find_reason(docker: &Docker, name: &str) -> Result<String> {
    let lines = read_logs(docker, name).await?;
    let mut latest_first = lines.iter().rev().filter(|line| !line.is_empty());
    let last = latest_first.clone().next();
    let reason = latest_first.find(|line| line.contains("ERROR:")).or(last);
    Ok(reason
        .cloned()
        .unwrap_or("It stopped without saying why".into()))
}

async fn stop(docker: &Docker, name: &str) -> Result<()> {
    let options = StopContainerOptionsBuilder::new().t(60).build();
    docker.stop_container(name, Some(options)).await?;
    Ok(())
}

async fn create(docker: &Docker, job: &Job, workload: &Workload, name: &str) -> Result<()> {
    wait_for_gateway(docker, workload).await?;
    pull(docker, &job.image).await?;
    let mut variables = list_variables(&job.environment);
    if job.is_cancelled {
        variables.push("IS_CANCELLED=true".into());
    }
    let body = ContainerCreateBody {
        image: Some(job.image.clone()),
        entrypoint: Some(job.command.clone()),
        user: Some("root".into()),
        env: Some(variables),
        labels: Some(HashMap::from([(JOB_LABEL.into(), job.id.clone())])),
        host_config: Some(beside(workload)),
        ..Default::default()
    };
    let options = CreateContainerOptionsBuilder::new().name(name).build();
    docker.create_container(Some(options), body).await?;
    Ok(())
}

async fn wait_for_gateway(docker: &Docker, workload: &Workload) -> Result<()> {
    let mut problem = format!("{} isn’t running", workload.name);
    for _ in 0..GATEWAY_TRIES {
        if let Err(error) = gateway::ensure(docker, workload).await {
            problem = error.to_string();
        }
        if is_ready(docker, workload).await {
            return Ok(());
        }
        sleep(Duration::from_secs(3)).await;
    }
    Err(problem.into())
}

pub async fn remove_unwanted(docker: &Docker, desired: &Receiver<ProtocolDesired>) -> Result<()> {
    let filters = HashMap::from([("label", vec![JOB_LABEL])]);
    let options = ListContainersOptionsBuilder::new()
        .all(true)
        .filters(&filters)
        .build();
    for container in docker.list_containers(Some(options)).await? {
        let (Some(id), Some(labels)) = (container.id, container.labels) else {
            continue;
        };
        let is_wanted = desired
            .borrow()
            .jobs
            .iter()
            .flatten()
            .any(|job| labels.get(JOB_LABEL) == Some(&job.id));
        if !is_wanted {
            stop(docker, &id).await?;
            remove_container(docker, &id).await?;
        }
    }
    Ok(())
}
