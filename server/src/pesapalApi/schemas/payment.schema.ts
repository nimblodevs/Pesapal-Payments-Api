import { z } from 'zod';

const httpUrlSchema = z
  .url()
  .refine((value) => ['http:', 'https:'].includes(new URL(value).protocol), {
    message: 'URL must use HTTP or HTTPS',
  });

const blankToUndefined = (value: unknown): unknown =>
  typeof value === 'string' && value.trim() === '' ? undefined : value;
const optionalText = (maxLength: number) =>
  z.preprocess(blankToUndefined, z.string().trim().max(maxLength).optional());
const optionalInteger = z.preprocess(
  (value) => {
    const normalized = blankToUndefined(value);
    if (typeof normalized === 'string' && /^\d+$/.test(normalized.trim())) {
      return Number(normalized.trim());
    }
    return normalized;
  },
  z.number().int().nonnegative().optional(),
);

const subscriptionDateSchema = z
  .string()
  .regex(/^\d{2}-\d{2}-\d{4}$/, 'Must use DD-MM-YYYY format')
  .refine((value) => {
    const match = /^(\d{2})-(\d{2})-(\d{4})$/.exec(value);
    if (!match) return false;
    const day = Number(match[1]);
    const month = Number(match[2]);
    const year = Number(match[3]);
    const date = new Date(0);
    date.setUTCHours(0, 0, 0, 0);
    date.setUTCFullYear(year, month - 1, day);
    return (
      date.getUTCFullYear() === year &&
      date.getUTCMonth() === month - 1 &&
      date.getUTCDate() === day
    );
  }, 'Must be a valid calendar date');

const subscriptionDetailsSchema = z
  .object({
    start_date: subscriptionDateSchema,
    end_date: subscriptionDateSchema,
    frequency: z.enum(['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY']),
  })
  .refine(
    ({ start_date, end_date }) => {
      const toSortableDate = (value: string) => {
        const [day, month, year] = value.split('-');
        return `${year}-${month}-${day}`;
      };
      return toSortableDate(end_date) > toSortableDate(start_date);
    },
    { path: ['end_date'], message: 'Must be after start_date' },
  );

const billingAddressSchema = z
  .object({
    email_address: z.preprocess(blankToUndefined, z.email().max(254).optional()),
    phone_number: z.preprocess(
      blankToUndefined,
      z.string().trim().min(1).max(32).optional(),
    ),
    country_code: z.preprocess(
      blankToUndefined,
      z
        .string()
        .trim()
        .regex(/^[A-Za-z]{2}$/, 'Must be a 2-letter country code')
        .transform((value) => value.toUpperCase())
        .optional(),
    ),
    first_name: optionalText(100),
    middle_name: optionalText(100),
    last_name: optionalText(100),
    line_1: optionalText(200),
    line_2: optionalText(200),
    city: optionalText(100),
    state: optionalText(3),
    postal_code: optionalInteger,
    zip_code: optionalInteger,
  })
  .refine((address) => Boolean(address.email_address || address.phone_number), {
    message: 'Provide an email_address or phone_number',
    path: ['email_address'],
  });

export const createPaymentSchema = z.object({
  id: z
    .string()
    .trim()
    .min(1)
    .max(50)
    .regex(/^[A-Za-z0-9._:-]+$/, 'Must contain only letters, numbers, dashes, underscores, dots, or colons')
    .optional(),
  currency: z
    .string()
    .trim()
    .regex(/^[A-Za-z]{3}$/, 'Must be a 3-letter ISO currency code')
    .transform((value) => value.toUpperCase()),
  amount: z.number().finite().positive(),
  description: z.string().trim().min(1).max(100),
  billing_address: billingAddressSchema,
    account_number: optionalText(50),
    subscription_details: subscriptionDetailsSchema.optional(),
  redirect_mode: z.preprocess(
    blankToUndefined,
    z.enum(['TOP_WINDOW', 'PARENT_WINDOW']).optional(),
  ),
  cancellation_url: z.preprocess(blankToUndefined, httpUrlSchema.optional()),
  branch: optionalText(100),
}).refine(
  (payment) => !payment.subscription_details || Boolean(payment.account_number),
  {
    path: ['account_number'],
    message: 'account_number is required when subscription_details are provided',
  },
);

export const createSubscriptionSchema = createPaymentSchema.refine(
  (payment) => Boolean(payment.account_number),
  {
    path: ['account_number'],
    message: 'account_number is required for subscription payments',
  },
);

export const refundRequestSchema = z.object({
  amount: z.number().finite().positive(),
  username: z.string().trim().min(1).max(100),
  remarks: z.string().trim().min(1).max(500),
});

export type RefundRequestInput = z.infer<typeof refundRequestSchema>;

export const trackingIdSchema = z.string().trim().min(1).max(100);

const merchantReferenceSchema = z.string().trim().min(1).max(50);

export const pesapalCallbackSchema = z.object({
  OrderTrackingId: trackingIdSchema,
  OrderMerchantReference: merchantReferenceSchema,
});

export const pesapalNotificationSchema = z.object({
  // PesaPal notifications use these exact PascalCase field names.
  OrderNotificationType: z.string().trim().min(1).max(30),
  OrderTrackingId: trackingIdSchema,
  OrderMerchantReference: merchantReferenceSchema,
});

export type CreatePaymentInput = z.infer<typeof createPaymentSchema>;
export type CreateSubscriptionInput = z.infer<typeof createSubscriptionSchema>;
export type PesapalCallbackInput = z.infer<typeof pesapalCallbackSchema>;
export type PesapalNotificationInput = z.infer<typeof pesapalNotificationSchema>;
