import { Router } from 'express';
import { getHealth } from '../controllers/health.controller.js';
import * as paymentController from '../controllers/payment.controller.js';
import * as pesapalController from '../controllers/pesapal.controller.js';
import { requirePaymentActionsApiKey } from '../middleware/payment-actions-auth.js';

export const healthRoutes = Router();
healthRoutes.get('/', getHealth);

export const paymentRoutes = Router();
paymentRoutes.post('/create', paymentController.createPayment);
paymentRoutes.post('/subscriptions', paymentController.createSubscription);
paymentRoutes.get('/callback', paymentController.handleCallback);
paymentRoutes.get('/:trackingId/status', paymentController.getPaymentStatus);
paymentRoutes.post('/:trackingId/cancel', requirePaymentActionsApiKey, paymentController.cancelPayment);
paymentRoutes.post('/:trackingId/refund', requirePaymentActionsApiKey, paymentController.requestPaymentRefund);

export const paymentResultRoutes = Router();
paymentResultRoutes.get('/', paymentController.showPaymentResult);

export const pesapalRoutes = Router();
pesapalRoutes.get('/ipn', pesapalController.handleIpn);
pesapalRoutes.post('/ipn', pesapalController.handleIpn);
pesapalRoutes.get('/access-token', requirePaymentActionsApiKey, pesapalController.getAccessToken);
pesapalRoutes.post('/register-ipn', requirePaymentActionsApiKey, pesapalController.registerIpn);
