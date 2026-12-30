typify::import_types!(schema = "protocol.json", derives = [PartialEq]);

pub use {
    ProtocolDesiredJobsItem as Job, ProtocolDesiredMesh as Mesh,
    ProtocolDesiredMeshNetworksItem as PrivateNetwork, ProtocolDesiredMeshPeersItem as Peer,
    ProtocolDesiredWorkloadsItem as Workload, ProtocolReport as Report,
};
