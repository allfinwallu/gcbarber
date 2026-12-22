import React from 'react';

// Menampilkan jawaban AI: baris data diubah jadi tabel, kalimat biasa tetap teks.
const POIN = /^\s*(?:[•\-]|\d+\.)\s+/;

function baris(line) {
  const s = line.replace(POIN, '').trim();
  if (s.endsWith(':')) return null; // judul bagian, bukan data
  const kolom = s.split(/\s+•\s+/);
  if (kolom.length >= 3) return kolom;
  const m = /^([^:=]{1,45}):\s+(.{1,110})$/.exec(s);
  return m && /\d/.test(m[2]) ? [m[1], m[2]] : null;
}

export function susunBlok(text) {
  const blok = [];
  for (const line of String(text || '').split('\n')) {
    const r = baris(line);
    const akhir = blok[blok.length - 1];
    if (r) {
      if (akhir && akhir.rows && akhir.cols === r.length) akhir.rows.push(r);
      else blok.push({ cols: r.length, rows: [r] });
    } else if (akhir && !akhir.rows) akhir.text += '\n' + line;
    else blok.push({ text: line });
  }
  return blok;
}

// Judul kolom ditentukan dari judul bagian di atas tabel dan jumlah kolomnya.
export function judulKolom(bagian, cols) {
  const b = bagian.toLowerCase();
  if (cols === 2) {
    const per = /per (orang|kelompok|tanggal|hari|minggu|bulan|tahun)[^\n]*:\s*$/.exec(b);
    if (!per) return ['Keterangan', 'Nilai'];
    return [{ orang: 'Nama', kelompok: 'Kelompok', tanggal: 'Tanggal', hari: 'Tanggal', minggu: 'Minggu', bulan: 'Bulan', tahun: 'Tahun' }[per[1]], 'Jumlah'];
  }
  if (cols === 3) return ['Tanggal', 'Keterangan', 'Jumlah'];
  if (cols === 4 && /daftar:\s*$/.test(b)) return ['Jam', 'Kapster', 'Pelanggan', 'Layanan'];
  if (cols === 4 && /transaksi[^\n]*:\s*$/.test(b)) return ['Waktu', 'Kapster', 'Layanan', 'Jumlah'];
  if (cols === 4) return ['Waktu', 'Oleh', 'Alasan', 'Jumlah'];
  if (cols === 5) return ['Tanggal', 'Jam', 'Oleh', 'Alasan', 'Jumlah'];
  return Array.from({ length: cols }, (_, i) => `Data ${i + 1}`);
}

export default function Jawaban({ text }) {
  const blok = susunBlok(text);
  return blok.map((b, i) => {
    if (!b.rows) {
      const t = b.text.replace(/^\n+|\n+$/g, '');
      return t ? <p key={i} className="whitespace-pre-wrap my-1">{t}</p> : null;
    }
    return (
      <div key={i} className="overflow-x-auto my-1.5">
        <table className="w-full border-collapse text-[11px]">
          <thead>
            <tr className="bg-sky-500/20 text-sky-300">
              {judulKolom(blok[i - 1]?.text || '', b.cols).map((h, k) => (
                <th key={k} className={`px-2 py-1 border border-neutral-500 ${k === b.cols - 1 ? 'text-right' : 'text-left'}`}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {b.rows.map((r, j) => (
              <tr key={j} className={j % 2 ? 'bg-white/5' : ''}>
                {r.map((c, k) => (
                  <td key={k} className={`px-2 py-1 align-top border border-neutral-600 ${k === r.length - 1 ? 'text-right font-bold' : ''}`}>{c}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  });
}
