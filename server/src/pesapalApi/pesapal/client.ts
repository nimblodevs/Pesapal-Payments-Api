import { config } from '../../config.js';
import { PesapalApiError } from '../../errors.js';
import type {
  CancelOrderResponse,
  IpNRegistrationResponse,
  RefundRequest,
  RefundRequestResponse,
  SubmitOrderRequest,
  SubmitOrderResponse,
  TransactionStatus,
} from './types.js';

interface TokenResponse {
  token?: string;
  expiryDate?: string;
  error?: { error_type?: string | null; code?: string | null; message?: string | null } | null;
  message?: string;
}

function hasErrorDetails(
  error: unknown,
): error is { error_type?: string | null; code?: string | null; message?: string | null } {
  if (typeof error !== 'object' || error === null) {
    return false;
  }

  const details = error as Record<string, unknown>;
  return ['error_type', 'code', 'message'].some(
    (key) => typeof details[key] === 'string' && details[key].trim().length > 0,
  );
}

function redactForLog(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(redactForLog);
  }
  if (typeof value !== 'object' || value === null) {
    return value;
  }

  return Object.fromEntries(
    Object.entries(value).map(([key, entry]) => [
      key,
      /token|secret|consumer_key|billing_address|redirect_url|authorization|account_number|confirmation_code|username|remarks/i.test(key)
        ? '[REDACTED]'
        : redactForLog(entry),
    ]),
  );
}

export class PesapalClient {
  private accessToken: string | undefined;
  private tokenExpiresAt = 0;
  private tokenRequest: Promise<string> | undefined;

  constructor(
    private readonly baseUrl = config.pesapalBaseUrl,
    private readonly consumerKey = config.pesapalConsumerKey,
    private readonly consumerSecret = config.pesapalConsumerSecret,
  ) { }

  async getAccessToken(): Promise<string> {
    return this.getToken();
  }

  async registerIpn(url: string): Promise<IpNRegistrationResponse> {
    console.log('### Get a PesaPal access token');
    await this.getToken();
    console.log('### Register the IPN URL');
    console.log(`[PesaPal] Registering IPN URL ${url}`);
    return this.request('/api/URLSetup/RegisterIPN', {
      method: 'POST',
      body: JSON.stringify({ url, ipn_notification_type: 'GET' }),
    });
  }

  async listIpns(): Promise<IpNRegistrationResponse[]> {
    return this.request('/api/URLSetup/GetIpnList', { method: 'GET' });
  }

  async submitOrder(order: SubmitOrderRequest): Promise<SubmitOrderResponse> {
    console.log(
      `[PesaPal] Submitting order ${order.id} for ${order.amount} ${order.currency}`,
    );
    return this.request('/api/Transactions/SubmitOrderRequest', {
      method: 'POST',
      body: JSON.stringify(order),
    });
  }

  async cancelOrder(orderTrackingId: string): Promise<CancelOrderResponse> {
    console.log(`[PesaPal] Requesting cancellation for ${orderTrackingId}`);
    return this.request('/api/Transactions/CancelOrder', {
      method: 'POST',
      body: JSON.stringify({ order_tracking_id: orderTrackingId }),
    });
  }

  async requestRefund(refund: RefundRequest): Promise<RefundRequestResponse> {
    console.log('[PesaPal] Submitting refund request');
    return this.request('/api/Transactions/RefundRequest', {
      method: 'POST',
      body: JSON.stringify(refund),
    });
  }

  async getTransactionStatus(orderTrackingId: string): Promise<TransactionStatus> {
    const url = this.endpoint('/api/Transactions/GetTransactionStatus');
    url.searchParams.set('orderTrackingId', orderTrackingId);
    console.log(`[PesaPal] Requesting transaction status for ${orderTrackingId}`);
    return this.request(url.toString(), { method: 'GET' }, { allowPendingPayment: true });
  }

  private async getToken(): Promise<string> {
    if (this.accessToken && this.tokenExpiresAt > Date.now() + 30_000) {
      return this.accessToken;
    }

    this.tokenRequest ??= this.fetchToken();
    try {
      return await this.tokenRequest;
    } finally {
      this.tokenRequest = undefined;
    }
  }

  private async fetchToken(): Promise<string> {
    console.log('[PesaPal] Requesting a new access token');
    const url = `${this.baseUrl}/api/Auth/RequestToken`;
    const body = JSON.stringify({
      consumer_key: this.consumerKey,
      consumer_secret: this.consumerSecret,
    });
    console.log(`[PesaPal] Request POST ${new URL(url).pathname}`);
    this.logRequestBody(body);
    const response = await this.fetchResponse(url, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body,
    });
    const data = await this.readJson<TokenResponse>(response);
    if (!response.ok || hasErrorDetails(data.error) || !data.token) {
      throw new PesapalApiError(
        data.error?.message ?? data.message ?? 'PesaPal authentication failed',
        response.ok ? 502 : response.status,
      );
    }

    const expiry = data.expiryDate ? Date.parse(data.expiryDate) : Number.NaN;
    this.accessToken = data.token;
    this.tokenExpiresAt = Number.isFinite(expiry) ? expiry : Date.now() + 4 * 60_000;
    return data.token;
  }

  private async request<T>(
    path: string,
    init: RequestInit,
    options: { allowPendingPayment?: boolean } = {},
  ): Promise<T> {
    const token = await this.getToken();
    const url = path.startsWith('http') ? path : this.endpoint(path).toString();
    const requestUrl = new URL(url);
    const method = init.method ?? 'GET';
    const startedAt = Date.now();
    console.log(`[PesaPal] Request ${method} ${requestUrl.pathname}`);
    this.logRequestBody(init.body);
    const response = await this.fetchResponse(url, {
      ...init,
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        ...init.headers,
      },
    });
    console.log(
      `[PesaPal] ${method} ${requestUrl.pathname} -> ${response.status} (${Date.now() - startedAt}ms)`,
    );
    const data = await this.readJson<
      T & { error?: { error_type?: string | null; code?: string | null; message?: string | null } | null }
    >(response);
    const isPendingPayment =
      options.allowPendingPayment === true &&
      data.error?.code === 'payment_details_not_found' &&
      data.error.message?.toLowerCase() === 'pending payment';
    if (!response.ok || (hasErrorDetails(data.error) && !isPendingPayment)) {
      throw new PesapalApiError(
        data.error?.message ?? `PesaPal request failed with HTTP ${response.status}`,
        response.ok ? 502 : response.status,
      );
    }
    return data;
  }

  private async readJson<T>(response: Response): Promise<T> {
    const body = await response.text();
    try {
      const data: unknown = JSON.parse(body);
      console.log(
        `[PesaPal] Response body (HTTP ${response.status}):`,
        JSON.stringify(redactForLog(data)),
      );
      return data as T;
    } catch {
      console.error(`[PesaPal] Response body was not valid JSON (HTTP ${response.status})`);
      throw new PesapalApiError(
        `PesaPal returned an invalid JSON response (HTTP ${response.status})`,
        response.status,
      );
    }
  }

  private logRequestBody(body: BodyInit | null | undefined): void {
    if (typeof body !== 'string') {
      return;
    }

    try {
      console.log('[PesaPal] Request body:', JSON.stringify(redactForLog(JSON.parse(body) as unknown)));
    } catch {
      console.error('[PesaPal] Request body omitted from logs because it is not valid JSON');
    }
  }

  private endpoint(path: string): URL {
    return new URL(path.replace(/^\/+/, ''), `${this.baseUrl.replace(/\/+$/, '')}/`);
  }

  private async fetchResponse(url: string, init: RequestInit): Promise<Response> {
    try {
      return await fetch(url, { ...init, signal: AbortSignal.timeout(15_000) });
    } catch (error) {
      console.error(`[PesaPal] Network request to ${new URL(url).pathname} failed:`, error instanceof Error ? error.message : error);
      throw new PesapalApiError('Unable to reach PesaPal API', 502);
    }
  }
}

export const pesapalClient = new PesapalClient();
