use std::{collections::HashMap, time::Duration};

use bollard::{
    Docker,
    models::ContainerCreateBody,
    query_parameters::{
        CreateContainerOptionsBuilder, ListContainersOptionsBuilder, StopContainerOptionsBuilder,
    },
};
use tokio::{sync::mpsc::UnboundedSender, time::sleep};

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

pub async fn run(docker: Docker, job: Job, workload: Workload, reports: UnboundedSender<Report>) {
    let job_id = job.id.clone();
    let report = match finish(&docker, &job, &workload).await {
        Ok(()) => Report::JobDone { job_id },
        Err(error) => Report::JobFailed {
            job_id,
            error: error.to_string(),
        },
    };
    let _ = reports.send(report);
}

async fn finish(docker: &Docker, job: &Job, workload: &Workload) -> Result<()> {
    let name = get_job_name(job);
    if docker.inspect_container(&name, None).await.is_err() {
        if job.is_cancelled {
            return Err("Cancelled".into());
        }
        pull(docker, &job.image).await?;
        create(docker, job, workload, &name).await?;
        docker.start_container(&name, None).await?;
    }
    loop {
        let container = docker.inspect_container(&name, None).await?;
        let state = container.state.unwrap_or_default();
        if state.running == Some(true) {
            if job.is_cancelled {
                stop(docker, &name).await?;
            }
            sleep(Duration::from_secs(1)).await;
            continue;
        }
        let exit_code = state.exit_code.unwrap_or_default();
        if exit_code == 0 {
            return Ok(());
        }
        let is_stopped = exit_code == STOPPED && !job.is_cancelled;
        if job.never_fails || is_stopped || INTERRUPTED.contains(&exit_code) {
            sleep(Duration::from_secs(5)).await;
            remove_container(docker, &name).await?;
            while let Err(error) = create(docker, job, workload, &name).await {
                eprintln!("Couldn’t start {name} again: {error}");
                sleep(Duration::from_secs(5)).await;
            }
            docker.start_container(&name, None).await?;
            continue;
        }
        let lines = read_logs(docker, &name).await?;
        let mut latest_first = lines.iter().rev().filter(|line| !line.is_empty());
        let last = latest_first.clone().next();
        let reason = latest_first.find(|line| line.contains("ERROR:")).or(last);
        return Err(reason
            .cloned()
            .unwrap_or("It stopped without saying why".into())
            .into());
    }
}

async fn stop(docker: &Docker, name: &str) -> Result<()> {
    let options = StopContainerOptionsBuilder::new().t(60).build();
    docker.stop_container(name, Some(options)).await?;
    Ok(())
}

async fn create(docker: &Docker, job: &Job, workload: &Workload, name: &str) -> Result<()> {
    wait_for_gateway(docker, workload).await?;
    let body = ContainerCreateBody {
        image: Some(job.image.clone()),
        entrypoint: Some(job.command.clone()),
        user: Some("root".into()),
        env: Some(list_variables(&job.environment)),
        labels: Some(HashMap::from([(JOB_LABEL.into(), job.id.clone())])),
        host_config: Some(beside(workload)),
        ..Default::default()
    };
    let options = CreateContainerOptionsBuilder::new().name(name).build();
    docker.create_container(Some(options), body).await?;
    Ok(())
}

async fn wait_for_gateway(docker: &Docker, workload: &Workload) -> Result<()> {
    for _ in 0..GATEWAY_TRIES {
        match gateway::ensure(docker, workload).await {
            Ok(()) if is_ready(docker, workload).await => return Ok(()),
            Ok(()) => {}
            Err(error) => eprintln!("Couldn’t start the gateway of {}: {error}", workload.name),
        }
        sleep(Duration::from_secs(3)).await;
    }
    gateway::ensure(docker, workload).await?;
    Err(format!("{} isn’t running", workload.name).into())
}

pub async fn remove_unwanted(docker: &Docker, desired: &ProtocolDesired) -> Result<()> {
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
