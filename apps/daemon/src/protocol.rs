typify::import_types!(schema = "protocol.json", derives = [PartialEq]);

pub use {
    ProtocolCheck as NetworkCheck, ProtocolDesiredMesh as Mesh,
    ProtocolDesiredMeshNetworksItem as PrivateNetwork, ProtocolDesiredMeshPeersItem as Peer,
    ProtocolDesiredQueriesItem as Query, ProtocolDesiredQueriesItemEngine as QueryEngine,
    ProtocolDesiredRelay as Relay, ProtocolDesiredWorkloadsItem as Workload,
    ProtocolFileReply as FileReply, ProtocolFileReplyResult as FileResult,
    ProtocolFileReplyResultFilesItem as VolumeFile, ProtocolFileRequest as FileRequest,
    ProtocolFileRequestAction as FileAction, ProtocolReport as Report,
    ProtocolVerdict as NetworkVerdict,
};
