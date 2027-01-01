typify::import_types!(schema = "protocol.json", derives = [PartialEq]);

pub use {
    ProtocolDesiredMesh as Mesh, ProtocolDesiredMeshNetworksItem as PrivateNetwork,
    ProtocolDesiredMeshPeersItem as Peer, ProtocolDesiredQueriesItem as Query,
    ProtocolDesiredQueriesItemEngine as QueryEngine, ProtocolDesiredRelay as Relay,
    ProtocolDesiredWorkloadsItem as Workload, ProtocolReport as Report,
};
