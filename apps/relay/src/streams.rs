use std::{io, pin::Pin};

use bytes::Bytes;
use http_body_util::{BodyExt, StreamBody};
use hyper::body::{Frame, Incoming};
use tokio::io::{AsyncRead, AsyncWrite};
use tokio_util::io::{ReaderStream, StreamReader};

use crate::Body;

const CHUNK_SIZE: usize = 16 * 1024;

pub trait Stream: AsyncRead + AsyncWrite + Send {}
impl<T: AsyncRead + AsyncWrite + Send> Stream for T {}

pub type AnyStream = Pin<Box<dyn Stream>>;

pub fn read_body(body: Incoming) -> impl AsyncRead + Send + Unpin {
    StreamReader::new(body.map_err(io::Error::other).into_data_stream())
}

pub fn send_body(reader: impl AsyncRead + Send + Sync + 'static) -> Body {
    let chunks = ReaderStream::with_capacity(reader, CHUNK_SIZE);
    let frames = futures_util::TryStreamExt::map_ok(chunks, Frame::<Bytes>::data);
    StreamBody::new(frames).map_err(Into::into).boxed()
}
