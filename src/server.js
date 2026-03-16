const crypto = require('crypto');
const path = require('path');
const express = require('express');
const axios = require('axios');
const { v4: uuidv4 } = require('uuid');
require('dotenv').config();

const app = express();
const port = Number(process.env.PORT || 3000);

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, '..', 'public')));

function requiredEnv(name) {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

function createSha512Hash(value) {
  return crypto.createHash('sha512').update(value).digest('hex');
}

function buildInitializePayload() {
  const transactionId = uuidv4();
  const productId = requiredEnv('PRODUCT_ID');
  const payItemId = requiredEnv('PAY_ITEM_ID');
  const macKey = requiredEnv('MAC_KEY');
  const amount = String(process.env.INVOICE_AMOUNT || '500000');
  const redirectUrl = process.env.REDIRECT_URL || `${process.env.BASE_URL || `http://localhost:${port}`}/callback`;

  const hashInput = `${transactionId}${productId}${payItemId}${amount}${redirectUrl}${macKey}`;
  const hash = createSha512Hash(hashInput);

  return {
    transaction_id: transactionId,
    product_id: productId,
    pay_item_id: payItemId,
    amount,
    redirect_url: redirectUrl,
    hash,
    currency: String(process.env.INVOICE_CURRENCY || '566')
  };
}

async function verifyTransactionStatus({ transactionId, amount }) {
  const inquiryUrl = requiredEnv('INTERSWITCH_INQUIRY_URL');
  const productId = requiredEnv('PRODUCT_ID');
  const macKey = requiredEnv('MAC_KEY');

  const hash = createSha512Hash(`${transactionId}${productId}${macKey}`);

  const headers = {
    Hash: hash
  };

  if (process.env.INTERSWITCH_AUTH_TOKEN) {
    headers.Authorization = `Bearer ${process.env.INTERSWITCH_AUTH_TOKEN}`;
  }

  if (process.env.INTERSWITCH_CLIENT_ID) {
    headers['X-Client-Id'] = process.env.INTERSWITCH_CLIENT_ID;
  }

  if (process.env.INTERSWITCH_CLIENT_SECRET) {
    headers['X-Client-Secret'] = process.env.INTERSWITCH_CLIENT_SECRET;
  }

  const response = await axios.get(inquiryUrl, {
    params: {
      productid: productId,
      transactionreference: transactionId,
      amount: amount || process.env.INVOICE_AMOUNT || '500000'
    },
    headers,
    timeout: 15000
  });

  return response.data;
}

function extractVerificationResult(inquiryResponse) {
  const statusValue = (
    inquiryResponse?.status ||
    inquiryResponse?.responseCode ||
    inquiryResponse?.ResponseCode ||
    inquiryResponse?.transactionstatus ||
    inquiryResponse?.TransactionStatus ||
    ''
  )
    .toString()
    .toLowerCase();

  const successful = ['00', 'success', 'successful', 'approved', 'paid', 'completed'].includes(statusValue);

  return {
    successful,
    statusValue: statusValue || 'unknown',
    raw: inquiryResponse
  };
}

app.post('/initialize-payment', (req, res) => {
  try {
    const payload = buildInitializePayload();
    return res.status(200).json({ ok: true, data: payload });
  } catch (error) {
    return res.status(500).json({
      ok: false,
      message: 'Failed to initialize payment',
      error: error.message
    });
  }
});

app.get('/callback', async (req, res) => {
  const transactionId = req.query.txnref || req.query.transactionreference || req.query.transaction_id;
  const amount = req.query.amount;

  if (!transactionId) {
    return res.status(400).send(`
      <h1>Payment Verification Failed</h1>
      <p>Missing transaction reference.</p>
      <a href="/">Back to Invoice</a>
    `);
  }

  try {
    const inquiryResponse = await verifyTransactionStatus({
      transactionId: String(transactionId),
      amount: amount ? String(amount) : undefined
    });

    const result = extractVerificationResult(inquiryResponse);

    if (result.successful) {
      return res.status(200).send(`
        <h1>Payment Successful</h1>
        <p>Your payment has been verified by the server.</p>
        <p><strong>Transaction ID:</strong> ${transactionId}</p>
        <a href="/">Back to Invoice</a>
      `);
    }

    return res.status(400).send(`
      <h1>Payment Failed or Pending</h1>
      <p>Server verification indicates status: <strong>${result.statusValue}</strong></p>
      <p><strong>Transaction ID:</strong> ${transactionId}</p>
      <a href="/">Back to Invoice</a>
    `);
  } catch (error) {
    const allowMockFallback = (process.env.MOCK_INQUIRY_FALLBACK || '').toLowerCase() === 'true';

    if (allowMockFallback) {
      return res.status(200).send(`
        <h1>Payment Successful (Mock Verification)</h1>
        <p>The inquiry API call failed, so demo fallback is active.</p>
        <p><strong>Transaction ID:</strong> ${transactionId}</p>
        <p><strong>Error:</strong> ${error.message}</p>
        <a href="/">Back to Invoice</a>
      `);
    }

    return res.status(502).send(`
      <h1>Payment Verification Error</h1>
      <p>Could not verify transaction with Interswitch.</p>
      <p><strong>Error:</strong> ${error.message}</p>
      <a href="/">Back to Invoice</a>
    `);
  }
});

app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ ok: false, message: 'Unexpected server error' });
});

const server = app.listen(port, () => {
  console.log(`Instant Invoice demo running at http://localhost:${port}`);
});

server.on('error', (error) => {
  if (error.code === 'EADDRINUSE') {
    console.error(`Port ${port} is already in use. Stop the existing process or set a different PORT in .env.`);
    process.exit(1);
  }

  console.error('Server failed to start:', error.message);
  process.exit(1);
});
