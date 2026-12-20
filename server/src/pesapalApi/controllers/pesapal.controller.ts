import type { Request, Response } from 'express';
import { pesapalNotificationSchema } from '../schemas/payment.schema.js';
import { pesapalClient } from '../pesapal/client.js';
import { reconcileNotification, registerIpn as registerIpnService } from '../services/payment.service.js';

export async function getAccessToken(_req: Request, res: Response): Promise<void> {
  const accessToken = await pesapalClient.getAccessToken();
  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json({ success: true, data: { access_token: accessToken } });
}

export async function handleIpn(req: Request, res: Response): Promise<void> {
  const payload = req.method === 'GET' ? req.query : req.body;

  try {
    const notification = pesapalNotificationSchema.parse(payload);
    console.log(
      `[IPN] Received ${req.method} notification for tracking ID ${notification.OrderTrackingId}, merchant reference ${notification.OrderMerchantReference}`,
    );
    await reconcileNotification(notification);
    console.log(`[IPN] Reconciled tracking ID ${notification.OrderTrackingId} successfully`);
    res.status(200).json({ ...notification, status: 200 });
  } catch (error) {
    const body = typeof payload === 'object' && payload !== null ? payload : {};
    const fields = body as Record<string, unknown>;
    console.error('PesaPal IPN processing failed:', error);
    res.status(500).json({
      OrderNotificationType:
        typeof fields.OrderNotificationType === 'string' ? fields.OrderNotificationType : '',
      OrderTrackingId: typeof fields.OrderTrackingId === 'string' ? fields.OrderTrackingId : '',
      OrderMerchantReference:
        typeof fields.OrderMerchantReference === 'string' ? fields.OrderMerchantReference : '',
      status: 500,
    });
  }
}

export async function registerIpn(_req: Request, res: Response): Promise<void> {
  const registration = await registerIpnService();
  console.log(`[IPN Registration] Registered IPN with ID ${registration.ipn_id}`);
  res.status(201).json({ success: true, data: registration });
}
