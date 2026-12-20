const QRCode = require('qrcode');
const db = require('./db');

async function generateUpiQrDataUrl(upiUri) {
  if (!upiUri) return '';
  return QRCode.toDataURL(upiUri, {
    width: 320,
    margin: 2,
    color: {
      dark: '#061826',
      light: '#ffffff'
    }
  });
}

async function generateUpiQrBuffer(upiUri) {
  if (!upiUri) return null;
  return QRCode.toBuffer(upiUri, {
    width: 380,
    margin: 2,
    color: {
      dark: '#061826',
      light: '#ffffff'
    }
  });
}

async function buildPaymentDetails({ amount, orderCode }) {
  const settings = db.getSettings();
  const upiUri = db.buildUpiUri({
    upiId: settings.upi_id,
    payeeName: settings.upi_payee_name || settings.stall_name,
    amount,
    orderCode
  });
  const qrDataUrl = upiUri ? await generateUpiQrDataUrl(upiUri) : '';
  return {
    upiId: settings.upi_id || '',
    payeeName: settings.upi_payee_name || settings.stall_name || 'FreshCatch',
    amount: Number(amount || 0),
    orderCode: orderCode || '',
    upiUri,
    qrDataUrl
  };
}

module.exports = {
  generateUpiQrDataUrl,
  generateUpiQrBuffer,
  buildPaymentDetails
};
