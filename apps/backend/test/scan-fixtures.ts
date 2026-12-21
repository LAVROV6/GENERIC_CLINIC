import { createCanvas } from '@napi-rs/canvas';
import PDFDocument from 'pdfkit';
import { mrzCheckDigit } from '@ivf/shared';

/** Builds valid TD3 MRZ lines (check digits computed). Dates are YYMMDD. */
export function mrzLines(p: { state: string; surname: string; given: string; number: string; nationality: string; dob: string; sex: 'F' | 'M'; expiry: string }) {
  const pad = (s: string, n: number) => (s + '<'.repeat(n)).slice(0, n);
  const l1 = pad(`P<${p.state}${p.surname}<<${p.given.replace(/ /g, '<')}`, 44);
  const num = pad(p.number, 9);
  const personal = '<'.repeat(14);
  const parts = `${num}${mrzCheckDigit(num)}${p.nationality}${p.dob}${mrzCheckDigit(p.dob)}${p.sex}${p.expiry}${mrzCheckDigit(p.expiry)}${personal}<`;
  const composite = parts.slice(0, 10) + parts.slice(13, 20) + parts.slice(21, 43);
  return [l1, parts + mrzCheckDigit(composite)];
}

/** A passport data page "photo": printed fields at the top, MRZ at the bottom, optionally upside down. */
export function passportImage(opts: { rotate180?: boolean } = {}) {
  const lines = mrzLines({ state: 'FRA', surname: 'BENALI', given: 'AMINA SARAH', number: '18FV42731', nationality: 'FRA', dob: '880312', sex: 'F', expiry: '330614' });
  const c = createCanvas(1500, 1000);
  const g = c.getContext('2d');
  g.fillStyle = '#f4efe6';
  g.fillRect(0, 0, 1500, 1000);
  if (opts.rotate180) { g.translate(1500, 1000); g.rotate(Math.PI); }
  g.fillStyle = '#c9bfae';
  g.fillRect(60, 160, 330, 420); // photo placeholder
  g.fillStyle = '#222';
  g.font = '28px DejaVu Sans';
  g.fillText('PASSEPORT / PASSPORT        RÉPUBLIQUE FRANÇAISE', 60, 90);
  const rows = [
    ['Nom / Surname', 'BENALI'], ['Prénoms / Given names', 'Amina, Sarah'], ['Nationalité / Nationality', 'Française'],
    ['Date de naissance / Date of birth', '12 03 1988'], ['Lieu de naissance / Place of birth', 'LYON'],
    ['Date de délivrance / Date of issue', '15 06 2023'], ['Date d\'expiration / Date of expiry', '14 06 2033'],
  ];
  rows.forEach(([label, value], i) => {
    g.font = '20px DejaVu Sans';
    g.fillText(label, 440, 190 + i * 60);
    g.font = 'bold 26px DejaVu Sans';
    g.fillText(value, 440, 218 + i * 60);
  });
  g.font = '38px DejaVu Sans Mono';
  g.fillText(lines[0], 40, 860);
  g.fillText(lines[1], 40, 930);
  return { png: c.toBuffer('image/png'), lines };
}

/** A filled-in registration form (French), as a phone photo would look after cropping. */
export function patientFormImage() {
  const c = createCanvas(1240, 1500);
  const g = c.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, 1240, 1500);
  g.fillStyle = '#111';
  g.font = 'bold 40px DejaVu Sans';
  g.fillText('Fiche de renseignements patient', 80, 110);
  g.font = '30px DejaVu Sans';
  const rows = [
    'Nom : HADDAD',
    'Prénom : Leila',
    'Date de naissance : 24/11/1990',
    'Nationalité : Algérienne',
    'Pays de résidence : France',
    'Ville : Marseille',
    'Téléphone : +33 6 12 34 56 78',
    'WhatsApp : +213 551 23 45 67',
    'E-mail : leila.haddad@example.com',
    'Personne à contacter : Karim Haddad +33 6 98 76 54 32',
    'Numéro de passeport : 21AB45678',
  ];
  rows.forEach((r, i) => g.fillText(r, 80, 220 + i * 95));
  return c.toBuffer('image/png');
}

function pdf(build: (doc: PDFKit.PDFDocument) => void): Promise<Buffer> {
  const doc = new PDFDocument({ size: 'A4', margin: 50 });
  const chunks: Buffer[] = [];
  doc.on('data', (d: Buffer) => chunks.push(d));
  const done = new Promise<Buffer>((r) => doc.on('end', () => r(Buffer.concat(chunks))));
  build(doc);
  doc.end();
  return done;
}

/** A lab report with a text layer (no OCR needed). */
export const labResultPdf = () =>
  pdf((doc) => {
    doc.fontSize(18).text('Laboratoire Central — Résultats d\'analyses');
    doc.moveDown().fontSize(12).text('Patient : Leila HADDAD');
    doc.text('Date de naissance : 24/11/1990');
    doc.text('Date de prélèvement : 02/12/2026');
    doc.moveDown().text('AMH ........ 2.1 ng/mL');
    doc.text('FSH ........ 6.4 UI/L');
  });

/** A scanned document: an image inside a PDF, no text layer. */
export const scannedPdf = (png: Buffer) => pdf((doc) => { doc.image(png, 40, 40, { width: 515 }); });
