typify::import_types!(schema = "protocol.json", derives = [PartialEq]);

pub use {ProtocolDesiredWorkloadsItem as Workload, ProtocolReport as Report};
