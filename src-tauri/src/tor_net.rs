//! The Tor engine's own network connections, made by us so that Android's guard (HushGuard.kt) can tell them apart.
//! In Tor mode the guard drops everything Hush sends; only sockets passed to `protect` still reach the network, and those are exactly the ones made here.
use futures_util::{io::{AsyncRead, AsyncWrite}, stream::Pending};
use std::{collections::HashMap, io, net::SocketAddr, os::fd::{AsRawFd, RawFd}, pin::Pin, sync::{atomic::{AtomicU64, Ordering::SeqCst}, LazyLock}, task::{Context, Poll}};
use tokio_util::compat::{Compat, TokioAsyncReadCompatExt};
use tor_rtcompat::{CompoundRuntime, NetStreamListener, NetStreamProvider, PreferredRuntime, RuntimeSubstExt, StreamOps, TcpConnectOptions, TcpListenOptions};

pub type Rt = CompoundRuntime<PreferredRuntime, PreferredRuntime, PreferredRuntime, OwnTcp, PreferredRuntime, PreferredRuntime, PreferredRuntime>;
pub fn runtime() -> io::Result<Rt> { Ok(PreferredRuntime::current()?.with_tcp_provider(OwnTcp)) }

static OPEN: LazyLock<parking_lot::Mutex<HashMap<u64, RawFd>>> = LazyLock::new(Default::default);
static NEXT: AtomicU64 = AtomicU64::new(1);
#[cfg(target_os = "android")] fn protect(fd: RawFd) { crate::android_jni::protect(fd); }
#[cfg(not(target_os = "android"))] fn protect(_fd: RawFd) {}
/// The guard has just come up: connections made before it must keep working too.
pub fn protect_all() { for fd in OPEN.lock().values() { protect(*fd); } }

/// Registered for as long as the socket is open.
struct Entry(u64);
impl Entry { fn new(fd: RawFd) -> Self { let id = NEXT.fetch_add(1, SeqCst); let mut o = OPEN.lock(); o.insert(id, fd); protect(fd); Entry(id) } }
impl Drop for Entry { fn drop(&mut self) { OPEN.lock().remove(&self.0); } }
/// Field order matters: the entry goes before the socket is closed.
pub struct Conn { _entry: Entry, s: Compat<tokio::net::TcpStream> }
impl AsyncRead for Conn { fn poll_read(mut self: Pin<&mut Self>, c: &mut Context<'_>, b: &mut [u8]) -> Poll<io::Result<usize>> { Pin::new(&mut self.s).poll_read(c, b) } }
impl AsyncWrite for Conn {
    fn poll_write(mut self: Pin<&mut Self>, c: &mut Context<'_>, b: &[u8]) -> Poll<io::Result<usize>> { Pin::new(&mut self.s).poll_write(c, b) }
    fn poll_flush(mut self: Pin<&mut Self>, c: &mut Context<'_>) -> Poll<io::Result<()>> { Pin::new(&mut self.s).poll_flush(c) }
    fn poll_close(mut self: Pin<&mut Self>, c: &mut Context<'_>) -> Poll<io::Result<()>> { Pin::new(&mut self.s).poll_close(c) }
}
impl StreamOps for Conn {}

#[derive(Clone)] pub struct OwnTcp;
pub struct NoListener;
impl NetStreamListener for NoListener { type Stream = Conn; type Incoming = Pending<io::Result<(Conn, SocketAddr)>>;
    fn incoming(self) -> Self::Incoming { futures_util::stream::pending() }
    fn local_addr(&self) -> io::Result<SocketAddr> { Err(io::ErrorKind::Unsupported.into()) } }
#[async_trait::async_trait]
impl NetStreamProvider for OwnTcp { type Stream = Conn; type Listener = NoListener; type ConnectOptions = TcpConnectOptions; type ListenOptions = TcpListenOptions;
    async fn connect(&self, addr: &SocketAddr, _o: &TcpConnectOptions) -> io::Result<Conn> {
        let sock = if addr.is_ipv4() { tokio::net::TcpSocket::new_v4()? } else { tokio::net::TcpSocket::new_v6()? };
        let entry = Entry::new(sock.as_raw_fd());   // before connecting: the first packet already has to be let through
        let s = sock.connect(*addr).await?; let _ = s.set_nodelay(true);
        Ok(Conn { _entry: entry, s: s.compat() }) }
    async fn listen(&self, _a: &SocketAddr, _o: &TcpListenOptions) -> io::Result<NoListener> { Err(io::ErrorKind::Unsupported.into()) } }

#[cfg(test)]
mod tests { use super::*; use futures_util::{AsyncReadExt, AsyncWriteExt};
    #[test] fn sockets_are_registered_while_open() {
        tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap().block_on(async {
            let l = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap(); let a = l.local_addr().unwrap();
            let before = OPEN.lock().len(); let mut c = OwnTcp.connect(&a, &Default::default()).await.unwrap(); assert_eq!(OPEN.lock().len(), before + 1);
            let (mut p, _) = l.accept().await.unwrap(); tokio::io::AsyncWriteExt::write_all(&mut p, b"hi").await.unwrap(); let mut b = [0; 2]; c.read_exact(&mut b).await.unwrap(); assert_eq!(&b, b"hi"); c.write_all(b"x").await.unwrap();
            drop(c); assert_eq!(OPEN.lock().len(), before);
            assert!(OwnTcp.connect(&"127.0.0.1:1".parse().unwrap(), &Default::default()).await.is_err()); assert_eq!(OPEN.lock().len(), before);
        }); } }
