import { useEffect, useState } from 'react'
import { supabase } from './supabase'
import './App.css'
import QRCode from 'qrcode'

function AdminApp() {
  const [session, setSession] = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session)
      setLoading(false)
    })
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => setSession(s))
    return () => sub.subscription.unsubscribe()
  }, [])

  if (loading) return <div className="center">Memuat...</div>
  return session ? <Admin /> : <Login />
}

function Login() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function masuk(e) {
    e.preventDefault()
    setBusy(true)
    setError('')
    const { error } = await supabase.auth.signInWithPassword({ email, password })
    if (error) setError('Email atau password salah')
    setBusy(false)
  }

  return (
    <div className="center">
      <form className="card" onSubmit={masuk}>
        <h2>Live Album</h2>
        <input type="email" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} />
        <input type="password" placeholder="Password" value={password} onChange={(e) => setPassword(e.target.value)} />
        {error && <p className="err">{error}</p>}
        <button disabled={busy}>{busy ? 'Masuk...' : 'Masuk'}</button>
      </form>
    </div>
  )
}

function Admin() {
  const [albums, setAlbums] = useState([])
  const [title, setTitle] = useState('')
  const [error, setError] = useState('')
  const [open, setOpen] = useState(null)

  async function muat() {
    const { data, error } = await supabase
      .from('albums')
      .select('*')
      .order('created_at', { ascending: false })
    if (error) setError(error.message)
    else setAlbums(data)
  }

  useEffect(() => {
    muat()
  }, [])

  async function buat(e) {
    e.preventDefault()
    if (!title.trim()) return
    const expires = new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString()
    const { error } = await supabase
      .from('albums')
      .insert({ title: title.trim(), expires_at: expires })
    if (error) setError(error.message)
    else {
      setTitle('')
      setError('')
      muat()
    }
  }

  function salin(token) {
    navigator.clipboard.writeText(window.location.origin + '/?a=' + token)
    alert('Link album disalin')
  }

  if (open) return <AlbumDetail album={open} onBack={() => setOpen(null)} />

  return (
    <div className="wrap">
      <div className="bar">
        <h2>Album Saya</h2>
        <button className="ghost" onClick={() => supabase.auth.signOut()}>Keluar</button>
      </div>

      <form className="row" onSubmit={buat}>
        <input
          placeholder="Nama mempelai, mis. Dian & Andika"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
        <button>Buat Album</button>
      </form>

      {error && <p className="err">{error}</p>}

      {albums.map((a) => (
        <div className="item" key={a.id}>
          <div>
            <b>{a.title}</b>
            <small>Berlaku sampai {new Date(a.expires_at).toLocaleDateString('id-ID')}</small>
          </div>
          <div className="btns">
            <button onClick={() => setOpen(a)}>Buka</button>
            <button className="ghost" onClick={() => salin(a.token)}>Salin link</button>
          </div>
        </div>
      ))}
      {albums.length === 0 && <p className="muted">Belum ada album.</p>}
    </div>
  )
}

function AlbumDetail({ album, onBack }) {
  const [photos, setPhotos] = useState([])
  const [qr, setQr] = useState('')

  useEffect(() => {
    QRCode.toDataURL(window.location.origin + '/?a=' + album.token, { width: 600, margin: 2 }).then(setQr)
  }, [])
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)

  async function muat() {
    const { data } = await supabase
      .from('photos')
      .select('*')
      .eq('album_id', album.id)
      .order('created_at', { ascending: false })
    setPhotos(data || [])
  }

  useEffect(() => {
    muat()
  }, [])

  function urlFoto(path) {
    return supabase.storage.from('album-photos').getPublicUrl(path).data.publicUrl
  }

  async function proses(file) {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' })
    const skala = Math.min(1, 1600 / Math.max(bmp.width, bmp.height))
    const w = Math.round(bmp.width * skala)
    const h = Math.round(bmp.height * skala)
    const c = document.createElement('canvas')
    c.width = w
    c.height = h
    const ctx = c.getContext('2d')
    ctx.drawImage(bmp, 0, 0, w, h)
    const tinggi = Math.round(h * 0.07)
    ctx.fillStyle = 'rgba(0,0,0,0.55)'
    ctx.fillRect(0, h - tinggi, w, tinggi)
    ctx.fillStyle = '#fff'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.font = Math.round(tinggi * 0.5) + 'px sans-serif'
    ctx.fillText(album.title, w / 2, h - tinggi / 2)
    return new Promise((res) => c.toBlob(res, 'image/jpeg', 0.85))
  }

  async function unggah(e) {
    const files = Array.from(e.target.files)
    e.target.value = ''
    if (!files.length) return
    setBusy(true)
    let ok = 0
    let gagal = 0
    for (let i = 0; i < files.length; i++) {
      setStatus('Mengunggah ' + (i + 1) + ' dari ' + files.length + '...')
      try {
        const blob = await proses(files[i])
        const path = album.id + '/' + Date.now() + '-' + i + '.jpg'
        const up = await supabase.storage
          .from('album-photos')
          .upload(path, blob, { contentType: 'image/jpeg' })
        if (up.error) throw up.error
        const ins = await supabase
          .from('photos')
          .insert({ album_id: album.id, file_path: path })
        if (ins.error) throw ins.error
        ok++
      } catch (err) {
        gagal++
        setStatus('Gagal: ' + err.message)
      }
    }
    setStatus(ok + ' foto terunggah' + (gagal ? ', ' + gagal + ' gagal' : ''))
    setBusy(false)
    muat()
  }

  return (
    <div className="wrap">
      <div className="bar">
        <h2>{album.title}</h2>
        <button className="ghost" onClick={onBack}>Kembali</button>
      </div>

      {qr && (
        <div className="qrbox">
          <img src={qr} />
          <a href={qr} download={'qr-' + album.title + '.png'}>
            <button>Unduh QR</button>
          </a>
        </div>
      )}
      
      <input type="file" accept="image/jpeg" multiple onChange={unggah} disabled={busy} />
      {status && <p className="muted">{status}</p>}

      <p className="muted">{photos.length} foto di album ini</p>
      <div className="grid">
        {photos.map((p) => (
          <img key={p.id} src={urlFoto(p.file_path)} loading="lazy" />
        ))}
      </div>
    </div>
  )
}
export default function App() {
  const token = new URLSearchParams(window.location.search).get('a')
  return token ? <Guest token={token} /> : <AdminApp />
}

function Guest({ token }) {
  const [album, setAlbum] = useState(null)
  const [notFound, setNotFound] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [big, setBig] = useState(null)

  async function muat() {
    const { data, error } = await supabase.rpc('get_album', { p_token: token })
    if (!error) {
      if (data) {
        setAlbum(data)
        setNotFound(false)
      } else {
        setNotFound(true)
      }
    }
    setLoaded(true)
  }

  useEffect(() => {
    muat()
    const t = setInterval(muat, 5000)
    return () => clearInterval(t)
  }, [])

  function urlFoto(path) {
    return supabase.storage.from('album-photos').getPublicUrl(path).data.publicUrl
  }

  async function unduh(path) {
    try {
      const res = await fetch(urlFoto(path))
      const blob = await res.blob()
      const a = document.createElement('a')
      a.href = URL.createObjectURL(blob)
      a.download = 'foto.jpg'
      a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 2000)
    } catch (err) {
      window.open(urlFoto(path), '_blank')
    }
  }

  if (!loaded) return <div className="center">Memuat...</div>
  if (notFound || !album)
    return <div className="center">Album tidak ditemukan atau sudah berakhir.</div>

  return (
    <div className="wrap">
      <h2 className="judul">{album.title}</h2>
      <p className="muted">{album.photos.length} foto. Tap foto untuk membuka dan mengunduh.</p>

      <div className="grid2">
        {album.photos.map((p) => (
          <img key={p.id} src={urlFoto(p.path)} loading="lazy" onClick={() => setBig(p)} />
        ))}
      </div>

      {big && (
        <div className="overlay">
          <img src={urlFoto(big.path)} />
          <div className="overbtn">
            <button onClick={() => unduh(big.path)}>Unduh</button>
            <button className="ghost" onClick={() => setBig(null)}>Tutup</button>
          </div>
        </div>
      )}
    </div>
  )
}