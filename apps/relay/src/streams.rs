use std::{io, io::Cursor, pin::Pin};

use bytes::Bytes;
use futures_util::{StreamExt, TryStreamExt};
use http_body_util::{BodyExt, StreamBody};
use hyper::body::{Frame, Incoming};
use tokio::io::{AsyncRead, AsyncReadExt, AsyncWrite, join, split};
use tokio_util::{
    io::{ReaderStream, StreamReader},
    sync::CancellationToken,
};

use crate::Body;

pub const BUFFER_SIZE: usize = 64 * 1024;
const CHUNK_SIZE: usize = 16 * 1024;

pub trait Stream: AsyncRead + AsyncWrite + Send {}
impl<T: AsyncRead + AsyncWrite + Send> Stream for T {}

pub type AnyStream = Pin<Box<dyn Stream>>;

pub fn replay<S: AsyncRead + AsyncWrite + Send + Unpin + 'static>(
    start: Vec<u8>,
    stream: S,
) -> impl AsyncRead + AsyncWrite + Send + Unpin {
    let (reader, writer) = split(stream);
    join(Cursor::new(start).chain(reader), writer)
}

pub fn read_body(body: Incoming) -> impl AsyncRead + Send + Unpin {
    StreamReader::new(body.map_err(io::Error::other).into_data_stream())
}

pub fn send_body(reader: impl AsyncRead + Send + Sync + 'static, cut: CancellationToken) -> Body {
    let chunks = ReaderStream::with_capacity(reader, CHUNK_SIZE);
    let chunks = chunks.take_until(cut.cancelled_owned());
    let frames = chunks.map_ok(Frame::<Bytes>::data).map_err(Into::into);
    BodyExt::boxed(StreamBody::new(frames))
}
