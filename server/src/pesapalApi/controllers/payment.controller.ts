import type { Request, Response } from 'express';
import { config } from '../../config.js';
import {
  createPaymentSchema,
  createSubscriptionSchema,
  pesapalCallbackSchema,
  refundRequestSchema,
  trackingIdSchema,
} from '../schemas/payment.schema.js';
import * as paymentService from '../services/payment.service.js';

export async function createPayment(req: Request, res: Response): Promise<void> {
  // Validate the public request shape before forwarding any data to PesaPal.
  const input = createPaymentSchema.parse(req.body);
  console.log(`[Payment] Creating payment for merchant reference ${input.id ?? '(generated)'}`);
  const payment = await paymentService.createPayment(input);
  console.log(
    `[Payment] Created merchant reference ${payment.merchantReference} with tracking ID ${payment.orderTrackingId}`,
  );
  res.status(201).json({ success: true, data: payment });
}

export async function createSubscription(req: Request, res: Response): Promise<void> {
  const input = createSubscriptionSchema.parse(req.body);
  console.log(`[Subscription] Creating subscription for merchant reference ${input.id ?? '(generated)'}`);
  const payment = await paymentService.createPayment(input);
  console.log(
    `[Subscription] Created merchant reference ${payment.merchantReference} with tracking ID ${payment.orderTrackingId}`,
  );
  res.status(201).json({ success: true, data: payment });
}

export async function getPaymentStatus(req: Request, res: Response): Promise<void> {
  const trackingId = trackingIdSchema.parse(req.params.trackingId);
  console.log(`[Payment] Checking status for tracking ID ${trackingId}`);
  const status = await paymentService.getPaymentStatus(trackingId);
  console.log(`[Payment] Status for ${trackingId}: ${status.payment_status_description ?? 'unknown'} (${status.status_code ?? 'no-code'})`);
  res.json({ success: true, data: status });
}

export async function cancelPayment(req: Request, res: Response): Promise<void> {
  const trackingId = trackingIdSchema.parse(req.params.trackingId);
  console.log(`[Payment] Cancelling order for tracking ID ${trackingId}`);
  const result = await paymentService.cancelPayment(trackingId);
  console.log(`[Payment] Cancelled order for tracking ID ${trackingId}`);
  res.json({ success: true, data: result });
}

export async function requestPaymentRefund(req: Request, res: Response): Promise<void> {
  const trackingId = trackingIdSchema.parse(req.params.trackingId);
  const input = refundRequestSchema.parse(req.body);
  console.log(`[Payment] Requesting refund for tracking ID ${trackingId}`);
  const result = await paymentService.requestPaymentRefund(trackingId, input);
  console.log(`[Payment] Refund request completed for tracking ID ${trackingId}`);
  res.json({ success: true, data: result });
}

export async function handleCallback(req: Request, res: Response): Promise<void> {
  // Callback parameters are only identifiers; payment truth comes from GetTransactionStatus.
  const callback = pesapalCallbackSchema.parse({
    OrderTrackingId: req.query.OrderTrackingId,
    OrderMerchantReference: req.query.OrderMerchantReference,
  });
  console.log(
    `[Callback] Received tracking ID ${callback.OrderTrackingId}, merchant reference ${callback.OrderMerchantReference}`,
  );
  const status = await paymentService.reconcileNotification(callback);
  const returnUrl = new URL(config.frontendReturnUrl);
  returnUrl.searchParams.set('orderTrackingId', callback.OrderTrackingId);
  returnUrl.searchParams.set('merchantReference', callback.OrderMerchantReference);
  if (status.payment_status_description) {
    returnUrl.searchParams.set('paymentStatus', status.payment_status_description);
  }
  returnUrl.searchParams.set('statusCode', String(status.status_code ?? ''));
  res.redirect(303, returnUrl.toString());
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => {
    const entities: Record<string, string> = {
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    };
    return entities[character]!;
  });
}

export function showPaymentResult(req: Request, res: Response): void {
  const paymentStatus =
    typeof req.query.paymentStatus === 'string' ? req.query.paymentStatus : 'Unknown';
  const merchantReference =
    typeof req.query.merchantReference === 'string' ? req.query.merchantReference : 'Not provided';
  const orderTrackingId =
    typeof req.query.orderTrackingId === 'string' ? req.query.orderTrackingId : 'Not provided';
  const statusCode = typeof req.query.statusCode === 'string' ? req.query.statusCode : 'Not provided';

  res.type('html').send(`<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Payment result</title>
  </head>
  <body>
    <main>
      <h1>Payment result</h1>
      <p>Your payment status: <strong>${escapeHtml(paymentStatus)}</strong></p>
      <dl>
        <dt>Merchant reference</dt><dd>${escapeHtml(merchantReference)}</dd>
        <dt>Order tracking ID</dt><dd>${escapeHtml(orderTrackingId)}</dd>
        <dt>Status code</dt><dd>${escapeHtml(statusCode)}</dd>
      </dl>
      <p>Confirm the transaction status with PesaPal before fulfilling the order.</p>
    </main>
  </body>
</html>`);
}
