use std::{
    io,
    pin::Pin,
    sync::Arc,
    task::{Context, Poll, ready},
};

use tokio::{
    io::{AsyncRead, AsyncWrite, ReadBuf},
    net::TcpStream,
};

use crate::Relay;

pub struct Patient {
    relay: Arc<Relay>,
    stream: TcpStream,
    stalled: Option<Pin<Box<dyn Future<Output = ()> + Send>>>,
}

impl Patient {
    pub fn new(relay: Arc<Relay>, stream: TcpStream) -> Self {
        Self {
            relay,
            stream,
            stalled: None,
        }
    }
}

impl AsyncRead for Patient {
    fn poll_read(
        mut self: Pin<&mut Self>,
        context: &mut Context<'_>,
        buffer: &mut ReadBuf<'_>,
    ) -> Poll<io::Result<()>> {
        Pin::new(&mut self.stream).poll_read(context, buffer)
    }
}

impl AsyncWrite for Patient {
    fn poll_write(
        mut self: Pin<&mut Self>,
        context: &mut Context<'_>,
        data: &[u8],
    ) -> Poll<io::Result<usize>> {
        if let Poll::Ready(written) = Pin::new(&mut self.stream).poll_write(context, data) {
            self.stalled = None;
            return Poll::Ready(written);
        }
        let relay = self.relay.clone();
        let stalled = self
            .stalled
            .get_or_insert_with(|| Box::pin(async move { relay.memory.lose_patience().await }));
        ready!(stalled.as_mut().poll(context));
        self.stream.set_zero_linger()?;
        Poll::Ready(Err(io::ErrorKind::TimedOut.into()))
    }

    fn poll_flush(mut self: Pin<&mut Self>, context: &mut Context<'_>) -> Poll<io::Result<()>> {
        Pin::new(&mut self.stream).poll_flush(context)
    }

    fn poll_shutdown(mut self: Pin<&mut Self>, context: &mut Context<'_>) -> Poll<io::Result<()>> {
        Pin::new(&mut self.stream).poll_shutdown(context)
    }
}
