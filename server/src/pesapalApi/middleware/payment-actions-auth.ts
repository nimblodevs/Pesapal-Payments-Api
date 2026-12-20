import { timingSafeEqual } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { config } from '../../config.js';

export function requirePaymentActionsApiKey(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  const expectedKey = config.paymentActionsApiKey;
  console.log(`[Payment Actions Auth] Expected key is ${expectedKey ? 'configured' : 'not configured'}`);

  if (!expectedKey) {
    res.status(503).json({
      success: false,
      message: 'Payment action endpoints are disabled; configure PAYMENT_ACTIONS_API_KEY',
    });
    return;
  }

  const bearer = req.get('authorization')?.match(/^Bearer ([^\s]+)$/i)?.[1];
  if (!bearer) {
    res.setHeader('WWW-Authenticate', 'Bearer');
    res.status(401).json({ success: false, message: 'Bearer authentication is required' });
    return;
  }

  const supplied = Buffer.from(bearer, 'utf8');
  const expected = Buffer.from(expectedKey, 'utf8');
  if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
    res.setHeader('WWW-Authenticate', 'Bearer');
    res.status(401).json({ success: false, message: 'Invalid bearer token' });
    return;
  }

  next();
}
