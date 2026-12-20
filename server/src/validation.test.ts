import assert from 'node:assert/strict';
import { request as httpRequest } from 'node:http';
import test from 'node:test';
import { once } from 'node:events';

process.env.PESAPAL_CONSUMER_KEY = 'test-key';
process.env.PESAPAL_CONSUMER_SECRET = 'test-secret';
process.env.PESAPAL_IPN_ID = 'test-ipn-id';
process.env.PAYMENT_ACTIONS_API_KEY = 'test-payment-actions-key-0123456789abcdef';
process.env.APP_BASE_URL = 'https://example.com';
process.env.CORS_ORIGIN = 'http://localhost:3000';

const {
  createPaymentSchema,
  createSubscriptionSchema,
  pesapalCallbackSchema,
  pesapalNotificationSchema,
  refundRequestSchema,
} = await import('./pesapalApi/schemas/payment.schema.js');
const { PesapalClient } = await import('./pesapalApi/pesapal/client.js');
const { config } = await import('./config.js');
const { app } = await import('./app.js');

test('create order accepts a valid PesaPal request and normalizes currency', () => {
  const result = createPaymentSchema.safeParse({
    id: 'order-123',
    amount: 125.5,
    currency: 'kes',
    description: 'Invoice 123',
    billing_address: { email_address: 'buyer@example.com', country_code: 'ke' },
  });

  assert.equal(result.success, true);
  if (!result.success) return;
  const order = result.data;
  assert.equal(order.id, 'order-123');
  assert.equal(order.currency, 'KES');
  assert.equal(order.billing_address.country_code, 'KE');
  assert.equal(config.pesapalCallbackUrl, 'https://example.com/api/v1/payments/callback');
  assert.equal(config.pesapalIpnUrl, 'https://example.com/api/v1/pesapal/ipn');
  assert.equal(config.frontendReturnUrl, 'https://example.com/payment-result');
});

test('create order rejects invalid merchant references and absent billing contact', () => {
  const invalidReference = createPaymentSchema.safeParse({
    id: 'not valid',
    amount: 10,
    currency: 'KES',
    description: 'Invoice',
    billing_address: { email_address: 'buyer@example.com' },
  });
  assert.equal(invalidReference.success, false);

  const missingContact = createPaymentSchema.safeParse({
    id: 'valid-reference',
    amount: 10,
    currency: 'KES',
    description: 'Invoice',
    billing_address: { first_name: 'Buyer' },
  });
  assert.equal(missingContact.success, false);
});

test('create order normalizes blank optional fields from the PesaPal example', () => {
  const order = createPaymentSchema.parse({
    id: 'AA1122-3344ZZ',
    currency: 'KES',
    amount: 100,
    description: 'Payment description goes here',
    redirect_mode: '',
    branch: 'Store Name - HQ',
    billing_address: {
      email_address: 'john.doe@example.com',
      phone_number: '0723xxxxxx',
      country_code: 'KE',
      first_name: 'John',
      middle_name: '',
      last_name: 'Doe',
      line_1: 'Pesapal Limited',
      line_2: '',
      city: '',
      state: '',
      postal_code: '',
      zip_code: '',
    },
  });

  assert.equal(order.redirect_mode, undefined);
  assert.deepEqual(JSON.parse(JSON.stringify(order.billing_address)), {
    email_address: 'john.doe@example.com',
    phone_number: '0723xxxxxx',
    country_code: 'KE',
    first_name: 'John',
    last_name: 'Doe',
    line_1: 'Pesapal Limited',
  });
  const numericPostalCodes = createPaymentSchema.parse({
    amount: 100,
    currency: 'KES',
    description: 'Payment',
    billing_address: {
      email_address: 'buyer@example.com',
      postal_code: '00100',
      zip_code: '12345',
    },
  });
  assert.equal(numericPostalCodes.billing_address.postal_code, 100);
  assert.equal(numericPostalCodes.billing_address.zip_code, 12345);

  assert.equal(
    createPaymentSchema.safeParse({
      amount: 100,
      currency: 'KES',
      description: 'Payment',
      billing_address: { email_address: 'buyer@example.com', state: 'Nairobi' },
    }).success,
    false,
  );
});

test('create order validates recurring payment details and account number', () => {
  const recurringOrder = createPaymentSchema.parse({
    amount: 100,
    currency: 'KES',
    description: 'Monthly membership',
    billing_address: { email_address: 'buyer@example.com' },
    account_number: 'membership-1001',
    subscription_details: {
      start_date: '24-01-2027',
      end_date: '31-12-2027',
      frequency: 'MONTHLY',
    },
  });
  assert.equal(recurringOrder.account_number, 'membership-1001');
  assert.equal(recurringOrder.subscription_details?.frequency, 'MONTHLY');

  const orderWithoutAccount = createPaymentSchema.safeParse({
    amount: 100,
    currency: 'KES',
    description: 'Monthly membership',
    billing_address: { email_address: 'buyer@example.com' },
    subscription_details: {
      start_date: '24-01-2027',
      end_date: '31-12-2027',
      frequency: 'MONTHLY',
    },
  });
  assert.equal(orderWithoutAccount.success, false);

  const orderWithInvalidDate = createPaymentSchema.safeParse({
    amount: 100,
    currency: 'KES',
    description: 'Monthly membership',
    billing_address: { email_address: 'buyer@example.com' },
    account_number: 'membership-1001',
    subscription_details: {
      start_date: '31-02-2027',
      end_date: '31-12-2027',
      frequency: 'MONTHLY',
    },
  });
  assert.equal(orderWithInvalidDate.success, false);
});

test('subscription order requires an account number', () => {
  const subscription = {
    amount: 100,
    currency: 'KES',
    description: 'Monthly membership',
    billing_address: { email_address: 'buyer@example.com' },
  };
  assert.equal(createSubscriptionSchema.safeParse(subscription).success, false);
  assert.equal(
    createSubscriptionSchema.safeParse({
      ...subscription,
      account_number: 'membership-1001',
    }).success,
    true,
  );
});

test('notification requires PesaPal tracking and merchant references', () => {
  assert.deepEqual(pesapalNotificationSchema.parse({
    OrderTrackingId: 'tracking-123',
    OrderMerchantReference: 'order-123',
    OrderNotificationType: 'IPNCHANGE',
  }), {
    OrderTrackingId: 'tracking-123',
    OrderMerchantReference: 'order-123',
    OrderNotificationType: 'IPNCHANGE',
  });
  assert.equal(pesapalNotificationSchema.safeParse({ OrderTrackingId: 'tracking-123' }).success, false);
  assert.equal(
    pesapalNotificationSchema.safeParse({
      OrderTrackingId: 'tracking-123',
      OrderMerchantReference: 'subscription-123',
      OrderNotificationType: 'RECURRING',
    }).success,
    true,
  );
});

test('refund request validates the required fields', () => {
  assert.deepEqual(
    refundRequestSchema.parse({ amount: 50, username: 'operator', remarks: 'Service not provided' }),
    { amount: 50, username: 'operator', remarks: 'Service not provided' },
  );
  assert.equal(
    refundRequestSchema.safeParse({ amount: 0, username: 'operator', remarks: 'Invalid amount' }).success,
    false,
  );
});

test('callback accepts tracking and merchant references without notification type', () => {
  assert.deepEqual(
    pesapalCallbackSchema.parse({
      OrderTrackingId: 'tracking-123',
      OrderMerchantReference: 'order-123',
    }),
    {
      OrderTrackingId: 'tracking-123',
      OrderMerchantReference: 'order-123',
    },
  );
});

test('health endpoint reports API status and environment', async () => {
  const server = app.listen(0);
  await once(server, 'listening');
  try {
    const address = server.address();
    assert.ok(address && typeof address !== 'string');

    // Simulate a request received through a reverse proxy.
    const response = await fetch(`http://127.0.0.1:${address.port}/health`, {
      headers: { 'X-Forwarded-For': '203.0.113.10' },
    });
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.status, 'ok');
    assert.equal(body.provider, 'pesapal');
    assert.equal(body.environment, config.pesapalEnvironment);
    assert.doesNotThrow(() => new Date(body.timestamp).toISOString());
  } finally {
    server.close();
    await once(server, 'close');
  }
});

test('payment result page renders callback values as escaped text', async () => {
  const server = app.listen(0);
  await once(server, 'listening');
  try {
    const address = server.address();
    assert.ok(address && typeof address !== 'string');

    const response = await fetch(
      `http://127.0.0.1:${address.port}/payment-result?paymentStatus=%3Cscript%3E&merchantReference=invoice-1`,
    );
    const body = await response.text();

    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type') ?? '', /text\/html/);
    assert.match(body, /&lt;script&gt;/);
    assert.match(body, /invoice-1/);
    assert.doesNotMatch(body, /<script>/);
  } finally {
    server.close();
    await once(server, 'close');
  }
});

test('CORS allows configured origins and rejects other origins with 403', async () => {
  const server = app.listen(0);
  await once(server, 'listening');
  try {
    const address = server.address();
    assert.ok(address && typeof address !== 'string');

    const allowed = await fetch(`http://127.0.0.1:${address.port}/health`, {
      headers: { Origin: 'http://localhost:3000' },
    });
    assert.equal(allowed.headers.get('access-control-allow-origin'), 'http://localhost:3000');

    const rejected = await fetch(`http://127.0.0.1:${address.port}/health`, {
      headers: { Origin: 'http://localhost:5173' },
    });
    assert.equal(rejected.status, 403);
    assert.deepEqual(await rejected.json(), {
      success: false,
      message: 'Origin is not allowed by CORS',
    });
  } finally {
    server.close();
    await once(server, 'close');
  }
});

test('client preserves the sandbox base path and reuses an access token', async (context) => {
  const originalFetch = globalThis.fetch;
  const requests: Array<{ url: string; authorization: string | null }> = [];
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    const headers = new Headers(init?.headers);
    requests.push({ url, authorization: headers.get('Authorization') });
    if (url.endsWith('/api/Auth/RequestToken')) {
      return new Response(
        JSON.stringify({
          token: 'test-access-token',
          expiryDate: new Date(Date.now() + 240_000).toISOString(),
          error: null,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    return new Response(
      JSON.stringify({
        merchant_reference: 'order-123',
        payment_status_description: 'Completed',
        status_code: 1,
        error: { error_type: null, code: null, message: null },
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  };
  context.after(() => {
    globalThis.fetch = originalFetch;
  });

  const client = new PesapalClient(
    'https://cybqa.pesapal.com/pesapalv3',
    'test-key',
    'test-secret',
  );
  await client.getTransactionStatus('tracking-123');
  await client.getTransactionStatus('tracking-456');

  assert.equal(requests.length, 3);
  assert.equal(requests[0]?.url, 'https://cybqa.pesapal.com/pesapalv3/api/Auth/RequestToken');
  assert.match(requests[1]?.url ?? '', /\/pesapalv3\/api\/Transactions\/GetTransactionStatus\?/);
  assert.equal(requests[1]?.authorization, 'Bearer test-access-token');
  assert.equal(requests[2]?.authorization, 'Bearer test-access-token');
});

test('client returns pending transaction status and still rejects invalid tracking IDs', async (context) => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const url = String(input);
    if (url.endsWith('/api/Auth/RequestToken')) {
      return new Response(JSON.stringify({ token: 'test-access-token' }), { status: 200 });
    }
    if (url.includes('orderTrackingId=invalid-id')) {
      return new Response(
        JSON.stringify({
          error: {
            code: 'invalid_order_tracking_id',
            message: 'Invalid order id provided.',
          },
        }),
        { status: 200 },
      );
    }
    return new Response(
      JSON.stringify({
        merchant_reference: 'order-123',
        payment_status_description: 'INVALID',
        status_code: 0,
        error: {
          error_type: 'api_error',
          code: 'payment_details_not_found',
          message: 'Pending Payment',
        },
        status: '500',
      }),
      { status: 200 },
    );
  };
  context.after(() => {
    globalThis.fetch = originalFetch;
  });

  const client = new PesapalClient(
    'https://cybqa.pesapal.com/pesapalv3',
    'test-key',
    'test-secret',
  );
  const status = await client.getTransactionStatus('tracking-123');
  assert.equal(status.error && typeof status.error === 'object' && 'message' in status.error
    ? status.error.message
    : undefined, 'Pending Payment');
  await assert.rejects(client.getTransactionStatus('invalid-id'), /Invalid order id provided/);
});

test('callback reconciles PesaPal callback parameters without notification type', async (context) => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const url = String(input);
    if (url.endsWith('/api/Auth/RequestToken')) {
      return new Response(
        JSON.stringify({
          token: 'test-access-token',
          expiryDate: new Date(Date.now() + 240_000).toISOString(),
        }),
        { status: 200 },
      );
    }
    return new Response(
      JSON.stringify({
        merchant_reference: 'order-123',
        payment_status_description: 'Completed',
        status_code: 1,
        error: { error_type: null, code: null, message: null },
      }),
      { status: 200 },
    );
  };
  context.after(() => {
    globalThis.fetch = originalFetch;
  });

  const server = app.listen(0);
  await once(server, 'listening');
  try {
    const address = server.address();
    assert.ok(address && typeof address !== 'string');

    const callbackUrl = new URL(
      `http://127.0.0.1:${address.port}/api/v1/payments/callback`,
    );
    callbackUrl.searchParams.set('OrderTrackingId', 'tracking-123');
    callbackUrl.searchParams.set('OrderMerchantReference', 'order-123');
    const response = await new Promise<{
      statusCode: number | undefined;
      location: string | undefined;
    }>((resolve, reject) => {
      const request = httpRequest(callbackUrl, (incoming) => {
        incoming.resume();
        incoming.on('end', () => {
          resolve({
            statusCode: incoming.statusCode,
            location: incoming.headers.location,
          });
        });
      });
      request.on('error', reject);
      request.end();
    });

    assert.equal(response.statusCode, 303);
    assert.ok(response.location);
    const returnUrl = new URL(response.location);
    assert.equal(returnUrl.pathname, '/payment-result');
    assert.equal(returnUrl.searchParams.get('orderTrackingId'), 'tracking-123');
    assert.equal(returnUrl.searchParams.get('merchantReference'), 'order-123');
    assert.equal(returnUrl.searchParams.get('paymentStatus'), 'Completed');
  } finally {
    server.close();
    await once(server, 'close');
  }
});

test('client logs sanitized PesaPal request and response bodies', async (context) => {
  const originalFetch = globalThis.fetch;
  const originalLog = console.log;
  const logs: string[] = [];
  globalThis.fetch = async (input) => {
    const url = String(input);
    if (url.endsWith('/api/Auth/RequestToken')) {
      return new Response(JSON.stringify({ token: 'access-secret' }), { status: 200 });
    }
    return new Response(
      JSON.stringify({
        merchant_reference: 'order-123',
        redirect_url: 'https://checkout.example/private',
        access_token: 'response-secret',
      }),
      { status: 200 },
    );
  };
  console.log = (...args: Parameters<typeof console.log>) => {
    logs.push(args.map(String).join(' '));
  };
  context.after(() => {
    globalThis.fetch = originalFetch;
    console.log = originalLog;
  });

  const client = new PesapalClient(
    'https://cybqa.pesapal.com/pesapalv3',
    'consumer-key',
    'consumer-secret',
  );
  await client.submitOrder({
    id: 'order-123',
    currency: 'KES',
    amount: 125,
    description: 'Invoice',
    callback_url: 'https://example.com/callback',
    notification_id: 'ipn-123',
    billing_address: { email_address: 'buyer@example.com' },
    account_number: 'private-account-reference',
  });
  await client.requestRefund({
    confirmation_code: 'private-confirmation-code',
    amount: 125,
    username: 'private-operator',
    remarks: 'private-refund-remarks',
  });

  const output = logs.join('\n');
  assert.match(output, /Request body:.*"consumer_secret":"\[REDACTED\]"/);
  assert.match(output, /Request body:.*"billing_address":"\[REDACTED\]"/);
  assert.match(output, /Response body \(HTTP 200\):.*"access_token":"\[REDACTED\]"/);
  assert.match(output, /"redirect_url":"\[REDACTED\]"/);
  assert.doesNotMatch(
    output,
    /consumer-secret|access-secret|response-secret|buyer@example\.com|checkout\.example|private-account-reference|private-confirmation-code|private-operator|private-refund-remarks/,
  );
});

test('payment cancellation requires the configured bearer key', async (context) => {
  const originalFetch = globalThis.fetch;
  const requests: Array<{ url: string; body: string | undefined }> = [];
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    if (url.endsWith('/api/Auth/RequestToken')) {
      return new Response(JSON.stringify({ token: 'test-access-token' }), { status: 200 });
    }
    requests.push({ url, body: typeof init?.body === 'string' ? init.body : undefined });
    if (url.endsWith('/api/Transactions/CancelOrder')) {
      return new Response(JSON.stringify({ status: '200', message: 'Order successfully cancelled.' }), {
        status: 200,
      });
    }
    throw new Error(`Unexpected PesaPal request: ${url}`);
  };
  context.after(() => {
    globalThis.fetch = originalFetch;
  });

  const server = app.listen(0);
  await once(server, 'listening');
  try {
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    const url = `http://127.0.0.1:${address.port}/api/v1/payments/tracking-123/cancel`;

    const unauthorized = await originalFetch(url, { method: 'POST' });
    assert.equal(unauthorized.status, 401);
    assert.equal(requests.length, 0);

    const authorized = await originalFetch(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${config.paymentActionsApiKey}` },
    });
    assert.equal(authorized.status, 200);
    assert.deepEqual(await authorized.json(), {
      success: true,
      data: { status: '200', message: 'Order successfully cancelled.' },
    });
    assert.deepEqual(JSON.parse(requests[0]?.body ?? '{}'), {
      order_tracking_id: 'tracking-123',
    });
  } finally {
    server.close();
    await once(server, 'close');
  }
});

test('IPN registration endpoint requires a key and logs the PesaPal registration steps', async (context) => {
  const originalFetch = globalThis.fetch;
  const originalLog = console.log;
  const requests: Array<{ url: string; body: string | undefined; authorization: string | null }> = [];
  const logs: string[] = [];
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    const headers = new Headers(init?.headers);
    requests.push({
      url,
      body: typeof init?.body === 'string' ? init.body : undefined,
      authorization: headers.get('Authorization'),
    });
    if (url.endsWith('/api/Auth/RequestToken')) {
      return new Response(JSON.stringify({
        token: 'test-access-token',
        expiryDate: new Date(Date.now() + 240_000).toISOString(),
      }), { status: 200 });
    }
    if (url.endsWith('/api/URLSetup/RegisterIPN')) {
      return new Response(JSON.stringify({
        url: config.pesapalIpnUrl,
        ipn_id: 'registered-ipn-id',
        ipn_status: 1,
      }), { status: 200 });
    }
    throw new Error(`Unexpected PesaPal request: ${url}`);
  };
  console.log = (...args: Parameters<typeof console.log>) => {
    logs.push(args.map(String).join(' '));
  };
  context.after(() => {
    globalThis.fetch = originalFetch;
    console.log = originalLog;
  });

  const server = app.listen(0);
  await once(server, 'listening');
  try {
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    const url = `http://127.0.0.1:${address.port}/api/v1/pesapal/register-ipn`;
    const tokenUrl = `http://127.0.0.1:${address.port}/api/v1/pesapal/access-token`;

    const unauthorized = await originalFetch(url, { method: 'POST' });
    assert.equal(unauthorized.status, 401);
    assert.equal(requests.length, 0);

    const unauthorizedToken = await originalFetch(tokenUrl);
    assert.equal(unauthorizedToken.status, 401);
    assert.equal(requests.length, 0);

    const response = await originalFetch(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${config.paymentActionsApiKey}` },
    });
    assert.equal(response.status, 201);
    assert.deepEqual(await response.json(), {
      success: true,
      data: {
        url: config.pesapalIpnUrl,
        ipn_id: 'registered-ipn-id',
        ipn_status: 1,
      },
    });
    const registration = requests.find((request) => request.url.endsWith('/api/URLSetup/RegisterIPN'));
    assert.ok(registration);
    assert.deepEqual(JSON.parse(registration.body ?? '{}'), {
      url: config.pesapalIpnUrl,
      ipn_notification_type: 'GET',
    });
    assert.match(registration.authorization ?? '', /^Bearer /);
    assert.match(logs.join('\n'), /### Get a PesaPal access token/);
    assert.match(logs.join('\n'), /### Register the IPN URL/);

    const tokenResponse = await originalFetch(tokenUrl, {
      headers: { Authorization: `Bearer ${config.paymentActionsApiKey}` },
    });
    assert.equal(tokenResponse.status, 200);
    assert.equal(tokenResponse.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await tokenResponse.json(), {
      success: true,
      data: { access_token: 'test-access-token' },
    });
  } finally {
    server.close();
    await once(server, 'close');
  }
});

test('refund endpoint checks paid status and submits the PesaPal confirmation code', async (context) => {
  const originalFetch = globalThis.fetch;
  const requests: Array<{ url: string; body: string | undefined }> = [];
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    if (url.endsWith('/api/Auth/RequestToken')) {
      return new Response(JSON.stringify({ token: 'test-access-token' }), { status: 200 });
    }
    requests.push({ url, body: typeof init?.body === 'string' ? init.body : undefined });
    if (url.includes('/api/Transactions/GetTransactionStatus')) {
      const failed = url.includes('orderTrackingId=failed-tracking');
      return new Response(JSON.stringify({
        payment_status_description: failed ? 'Failed' : 'Completed',
        status_code: failed ? 2 : 1,
        amount: 100,
        confirmation_code: 'confirmation-123',
      }), { status: 200 });
    }
    if (url.endsWith('/api/Transactions/RefundRequest')) {
      return new Response(JSON.stringify({ status: '200', message: 'Refund request successfully' }), {
        status: 200,
      });
    }
    throw new Error(`Unexpected PesaPal request: ${url}`);
  };
  context.after(() => {
    globalThis.fetch = originalFetch;
  });

  const server = app.listen(0);
  await once(server, 'listening');
  try {
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    const url = `http://127.0.0.1:${address.port}/api/v1/payments/tracking-123/refund`;
    const headers = {
      Authorization: `Bearer ${config.paymentActionsApiKey}`,
      'Content-Type': 'application/json',
    };
    const body = JSON.stringify({ amount: 50, username: 'operator', remarks: 'Service not provided' });

    const accepted = await originalFetch(url, { method: 'POST', headers, body });
    assert.equal(accepted.status, 200);
    assert.deepEqual(await accepted.json(), {
      success: true,
      data: { status: '200', message: 'Refund request successfully' },
    });
    assert.deepEqual(JSON.parse(requests[1]?.body ?? '{}'), {
      confirmation_code: 'confirmation-123',
      amount: 50,
      username: 'operator',
      remarks: 'Service not provided',
    });

    const failed = await originalFetch(
      `http://127.0.0.1:${address.port}/api/v1/payments/failed-tracking/refund`,
      { method: 'POST', headers, body },
    );
    assert.equal(failed.status, 409);

    const overRefund = await originalFetch(
      `http://127.0.0.1:${address.port}/api/v1/payments/tracking-123/refund`,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({ amount: 101, username: 'operator', remarks: 'Over original amount' }),
      },
    );
    assert.equal(overRefund.status, 400);
    assert.equal(requests.filter((request) => request.url.endsWith('/api/Transactions/RefundRequest')).length, 1);
  } finally {
    server.close();
    await once(server, 'close');
  }
});

test('recurring IPN reconciles its account reference from PesaPal status data', async (context) => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const url = String(input);
    if (url.endsWith('/api/Auth/RequestToken')) {
      return new Response(JSON.stringify({ token: 'test-access-token' }), { status: 200 });
    }
    if (url.includes('/api/Transactions/GetTransactionStatus')) {
      return new Response(JSON.stringify({
        merchant_reference: 'initial-order-id',
        payment_status_description: 'Completed',
        status_code: 1,
        subscription_transaction_info: {
          account_reference: 'membership-1001',
          amount: 100,
          correlation_id: 12345,
        },
      }), { status: 200 });
    }
    throw new Error(`Unexpected PesaPal request: ${url}`);
  };
  context.after(() => {
    globalThis.fetch = originalFetch;
  });

  const server = app.listen(0);
  await once(server, 'listening');
  try {
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    const url = new URL(`http://127.0.0.1:${address.port}/api/v1/pesapal/ipn`);
    url.searchParams.set('OrderNotificationType', 'RECURRING');
    url.searchParams.set('OrderTrackingId', 'recurring-tracking-id');
    url.searchParams.set('OrderMerchantReference', 'membership-1001');

    const response = await originalFetch(url);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      OrderNotificationType: 'RECURRING',
      OrderTrackingId: 'recurring-tracking-id',
      OrderMerchantReference: 'membership-1001',
      status: 200,
    });
  } finally {
    server.close();
    await once(server, 'close');
  }
});

test('create payment forwards recurring options to PesaPal', async (context) => {
  const originalFetch = globalThis.fetch;
  let submittedOrder: Record<string, unknown> | undefined;
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    if (url.endsWith('/api/Auth/RequestToken')) {
      return new Response(JSON.stringify({ token: 'test-access-token' }), { status: 200 });
    }
    if (url.endsWith('/api/Transactions/SubmitOrderRequest')) {
      submittedOrder = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return new Response(JSON.stringify({
        order_tracking_id: 'tracking-recurring',
        merchant_reference: 'membership-1001',
        redirect_url: 'https://checkout.example/recurring',
      }), { status: 200 });
    }
    throw new Error(`Unexpected PesaPal request: ${url}`);
  };
  context.after(() => {
    globalThis.fetch = originalFetch;
  });

  const server = app.listen(0);
  await once(server, 'listening');
  try {
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    const response = await originalFetch(
      `http://127.0.0.1:${address.port}/api/v1/payments/create`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: 'initial-membership-order',
          amount: 100,
          currency: 'KES',
          description: 'Monthly membership',
          billing_address: { email_address: 'buyer@example.com' },
          account_number: 'membership-1001',
          subscription_details: {
            start_date: '24-01-2027',
            end_date: '31-12-2027',
            frequency: 'MONTHLY',
          },
        }),
      },
    );

    assert.equal(response.status, 201);
    assert.equal(submittedOrder?.account_number, 'membership-1001');
    assert.deepEqual(submittedOrder?.subscription_details, {
      start_date: '24-01-2027',
      end_date: '31-12-2027',
      frequency: 'MONTHLY',
    });
  } finally {
    server.close();
    await once(server, 'close');
  }
});

test('dedicated subscription endpoint creates a recurring PesaPal order', async (context) => {
  const originalFetch = globalThis.fetch;
  let submittedOrder: Record<string, unknown> | undefined;
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    if (url.endsWith('/api/Auth/RequestToken')) {
      return new Response(JSON.stringify({ token: 'test-access-token' }), { status: 200 });
    }
    if (url.endsWith('/api/Transactions/SubmitOrderRequest')) {
      submittedOrder = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return new Response(JSON.stringify({
        order_tracking_id: 'tracking-subscription',
        merchant_reference: 'membership-1002',
        redirect_url: 'https://checkout.example/subscription',
      }), { status: 200 });
    }
    throw new Error(`Unexpected PesaPal request: ${url}`);
  };
  context.after(() => {
    globalThis.fetch = originalFetch;
  });

  const server = app.listen(0);
  await once(server, 'listening');
  try {
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    const response = await originalFetch(
      `http://127.0.0.1:${address.port}/api/v1/payments/subscriptions`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: 'initial-membership-order-2',
          amount: 100,
          currency: 'KES',
          description: 'Monthly membership',
          billing_address: { email_address: 'buyer@example.com' },
          account_number: 'membership-1002',
          subscription_details: {
            start_date: '24-01-2027',
            end_date: '31-12-2027',
            frequency: 'MONTHLY',
          },
        }),
      },
    );

    assert.equal(response.status, 201);
    assert.equal(submittedOrder?.account_number, 'membership-1002');
    assert.deepEqual(submittedOrder?.subscription_details, {
      start_date: '24-01-2027',
      end_date: '31-12-2027',
      frequency: 'MONTHLY',
    });
  } finally {
    server.close();
    await once(server, 'close');
  }
});
