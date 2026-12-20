import cors from 'cors';
import express from 'express';
import { rateLimit } from 'express-rate-limit';
import helmet from 'helmet';
import { ZodError } from 'zod';
import { config } from './config.js';
import { HttpError, PesapalApiError } from './errors.js';
import { healthRoutes, paymentResultRoutes, paymentRoutes, pesapalRoutes } from './pesapalApi/routes/routes.js';

export const app = express();

app.disable('x-powered-by');
// Trust only the configured number of reverse-proxy hops so rate limiting uses
// the caller's forwarded IP instead of the proxy/load-balancer address.
app.set('trust proxy', config.trustProxyHops);
app.use(helmet());
app.use(
  cors({
    origin(origin, callback) {
      if (!origin || config.corsOrigin.includes(origin)) {
        callback(null, true);
        return;
      }
      console.warn(`[CORS] Rejected origin ${origin}`);
      callback(new HttpError(403, 'Origin is not allowed by CORS'));
    },
  }),
);
app.use(express.json({ limit: '100kb' }));
app.use(
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 100,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
  }),
);

// Log route activity without logging request bodies, which may contain buyer information.
app.use((req, res, next) => {
  const startedAt = Date.now();
  res.on('finish', () => {
    console.log(
      `[HTTP] ${req.method} ${req.originalUrl} -> ${res.statusCode} (${Date.now() - startedAt}ms)`,
    );
  });
  next();
});

app.use('/health', healthRoutes);
app.use('/api/v1/payments', paymentRoutes);
app.use('/api/v1/pesapal', pesapalRoutes);
app.use('/payment-result', paymentResultRoutes);
app.use((_req, res) => {
  res.status(404).json({ success: false, message: 'Route not found' });
});
app.use((error: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  if (error instanceof ZodError) {
    res.status(400).json({
      success: false,
      message: 'Validation failed',
      errors: error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      })),
    });
    return;
  }
  if (error instanceof HttpError) {
    res.status(error.statusCode).json({ success: false, message: error.message });
    return;
  }
  if (error instanceof PesapalApiError) {
    console.error(`PesaPal API error: ${error.message}`);
    res.status(502).json({ success: false, message: 'PesaPal service request failed' });
    return;
  }
  console.error('Unhandled API error:', error);
  res.status(500).json({ success: false, message: 'Internal server error' });
});
