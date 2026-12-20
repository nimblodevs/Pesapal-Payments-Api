import 'dotenv/config';

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

function validUrl(name: string, value: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${name} must be a valid URL`);
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error(`${name} must use HTTP or HTTPS`);
  }
  return url.toString();
}

const environment = process.env.PESAPAL_ENV ?? 'sandbox';
if (environment !== 'sandbox' && environment !== 'live') {
  throw new Error('PESAPAL_ENV must be either "sandbox" or "live"');
}

const port = Number(process.env.PORT ?? 4000);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('PORT must be a valid TCP port');
}

const trustProxyHops = Number(process.env.TRUST_PROXY_HOPS ?? 1);
if (!Number.isInteger(trustProxyHops) || trustProxyHops < 0) {
  throw new Error('TRUST_PROXY_HOPS must be a non-negative integer');
}

const corsOrigin = (process.env.CORS_ORIGIN ?? 'http://localhost:3000')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);
const appBaseUrl = validUrl('APP_BASE_URL', required('APP_BASE_URL'));
const paymentActionsApiKey = process.env.PAYMENT_ACTIONS_API_KEY?.trim() || undefined;
if (paymentActionsApiKey && paymentActionsApiKey.length < 32) {
  throw new Error('PAYMENT_ACTIONS_API_KEY must contain at least 32 characters when set');
}

export const config = {
  nodeEnv: process.env.NODE_ENV ?? 'development',
  port,
  trustProxyHops,
  corsOrigin,
  pesapalEnvironment: environment,
  pesapalConsumerKey: required('PESAPAL_CONSUMER_KEY'),
  pesapalConsumerSecret: required('PESAPAL_CONSUMER_SECRET'),
  paymentActionsApiKey,
  pesapalIpnId: process.env.PESAPAL_IPN_ID?.trim() || undefined,
  appBaseUrl,
  pesapalIpnUrl: new URL('/api/v1/pesapal/ipn', appBaseUrl).toString(),
  pesapalCallbackUrl: new URL('/api/v1/payments/callback', appBaseUrl).toString(),
  frontendReturnUrl: new URL('/payment-result', appBaseUrl).toString(),
  pesapalBaseUrl:
    environment === 'live' ? 'https://pay.pesapal.com/v3' : 'https://cybqa.pesapal.com/pesapalv3',
};
