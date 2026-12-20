import type { Request, Response } from 'express';
import { config } from '../../config.js';

export function getHealth(_req: Request, res: Response): void {
  res.status(200).json({
    status: 'ok',
    provider: 'pesapal',
    environment: config.pesapalEnvironment,
    timestamp: new Date().toISOString(),
  });
}
