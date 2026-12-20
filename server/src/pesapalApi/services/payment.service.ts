import { randomUUID } from 'node:crypto';
import { config } from '../../config.js';
import { HttpError, PesapalApiError } from '../../errors.js';
import { pesapalClient } from '../pesapal/client.js';
import type { SubmitOrderRequest } from '../pesapal/types.js';
import type {
  CreatePaymentInput,
  PesapalCallbackInput,
  PesapalNotificationInput,
  RefundRequestInput,
} from '../schemas/payment.schema.js';

export async function createPayment(input: CreatePaymentInput) {
  if (!config.pesapalIpnId) {
    console.error('[Payment] Cannot create payment because PESAPAL_IPN_ID is not configured');
    throw new HttpError(503, 'PESAPAL_IPN_ID is not configured; register the IPN URL first');
  }

  // Build the PesaPal order using server-side callback and IPN URLs.
  const order: SubmitOrderRequest = {
    id: input.id ?? randomUUID(),
    currency: input.currency,
    amount: input.amount,
    description: input.description,
    callback_url: config.pesapalCallbackUrl,
    notification_id: config.pesapalIpnId,
    billing_address: input.billing_address,
    ...(input.account_number ? { account_number: input.account_number } : {}),
    ...(input.subscription_details ? { subscription_details: input.subscription_details } : {}),
    ...(input.redirect_mode ? { redirect_mode: input.redirect_mode } : {}),
    ...(input.cancellation_url ? { cancellation_url: input.cancellation_url } : {}),
    ...(input.branch ? { branch: input.branch } : {}),
  };

  const result = await pesapalClient.submitOrder(order);
  if (!result.order_tracking_id || !result.redirect_url) {
    throw new PesapalApiError('PesaPal did not return a tracking ID and redirect URL');
  }

  return {
    orderTrackingId: result.order_tracking_id,
    merchantReference: result.merchant_reference,
    redirectUrl: result.redirect_url,
    message: result.message,
  };
}

export async function getPaymentStatus(trackingId: string) {
  return pesapalClient.getTransactionStatus(trackingId);
}

export async function cancelPayment(trackingId: string) {
  console.log(`[Payment Service] Cancelling order for tracking ID ${trackingId}`);
  const result = await pesapalClient.cancelOrder(trackingId);
  if (String(result.status) !== '200') {
    throw new PesapalApiError(result.message ?? 'PesaPal rejected the order cancellation');
  }
  console.log(`[Payment Service] Cancelled order for tracking ID ${trackingId}`);
  return result;
}

export async function requestPaymentRefund(
  trackingId: string,
  input: RefundRequestInput,
) {
  console.log(`[Payment Service] Processing refund for tracking ID ${trackingId}`);
  const status = await getPaymentStatus(trackingId);
  if (status.payment_status_description?.toUpperCase() !== 'COMPLETED') {
    throw new HttpError(409, 'Only completed payments can be refunded');
  }
  if (!status.confirmation_code) {
    throw new HttpError(409, 'PesaPal did not provide a payment confirmation code');
  }
  if (typeof status.amount !== 'number' || input.amount > status.amount) {
    throw new HttpError(400, 'Refund amount cannot exceed the amount paid');
  }

  const result = await pesapalClient.requestRefund({
    confirmation_code: status.confirmation_code,
    amount: input.amount,
    username: input.username,
    remarks: input.remarks,
  });
  const responseCodes = [result.error, result.status].filter(
    (code): code is string | number => code !== undefined && code !== null,
  );
  if (
    responseCodes.length === 0 ||
    responseCodes.some((code) => String(code) !== '200')
  ) {
    throw new PesapalApiError(result.message ?? 'PesaPal rejected the refund request');
  }
  console.log(`[Payment Service] Refund request completed for tracking ID ${trackingId}`);
  return result;
}

export async function reconcileNotification(
  notification: Pick<
    PesapalNotificationInput | PesapalCallbackInput,
    'OrderTrackingId' | 'OrderMerchantReference'
  > &
    Partial<Pick<PesapalNotificationInput, 'OrderNotificationType'>>,
) {
  const status = await getPaymentStatus(notification.OrderTrackingId);
  const expectedReference =
    notification.OrderNotificationType === 'RECURRING'
      ? status.subscription_transaction_info?.account_reference
      : status.merchant_reference;
  if (expectedReference !== notification.OrderMerchantReference) {
    throw new HttpError(400, 'PesaPal transaction reference does not match the notification');
  }
  return status;
}

export async function registerIpn() {
  const registration = await pesapalClient.registerIpn(config.pesapalIpnUrl);
  if (!registration.ipn_id || registration.ipn_status !== 1) {
    throw new PesapalApiError(`PesaPal did not activate the IPN URL: ${JSON.stringify(registration)}`);
  }
  return registration;
}
