export interface BillingAddress {
  email_address?: string;
  phone_number?: string;
  country_code?: string;
  first_name?: string;
  middle_name?: string;
  last_name?: string;
  line_1?: string;
  line_2?: string;
  city?: string;
  state?: string;
  postal_code?: number;
  zip_code?: number;
}

export interface SubmitOrderRequest {
  id: string;
  currency: string;
  amount: number;
  description: string;
  callback_url: string;
  notification_id: string;
  billing_address: BillingAddress;
  account_number?: string;
  subscription_details?: SubscriptionDetails;
  redirect_mode?: 'TOP_WINDOW' | 'PARENT_WINDOW';
  cancellation_url?: string;
  branch?: string;
}

export interface SubscriptionDetails {
  start_date: string;
  end_date: string;
  frequency: 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY';
}

export interface SubmitOrderResponse {
  order_tracking_id: string;
  merchant_reference: string;
  redirect_url: string;
  error: unknown;
  message?: string;
  status?: string;
}

export interface TransactionStatus {
  payment_method?: string;
  amount?: number;
  created_date?: string;
  confirmation_code?: string;
  payment_status_description?: string;
  description?: string;
  message?: string;
  payment_account?: string;
  call_back_url?: string;
  status_code?: number;
  merchant_reference?: string;
  account_number?: string | null;
  payment_status_code?: string | null;
  subscription_transaction_info?: {
    account_reference?: string;
    amount?: number;
    first_name?: string;
    last_name?: string;
    correlation_id?: string | number;
  };
  currency?: string;
  status?: string;
  error?: unknown;
}

export interface CancelOrderResponse {
  status?: string | number;
  message?: string;
}

export interface RefundRequest {
  confirmation_code: string;
  amount: number;
  username: string;
  remarks: string;
}

export interface RefundRequestResponse {
  status?: string | number;
  error?: string | number | null;
  message?: string;
}

export interface IpNRegistrationResponse {
  url: string;
  ipn_id: string;
  ipn_status?: number;
  status?: string;
  error?: unknown;
}

export interface PesapalNotification {
  OrderNotificationType: string;
  OrderTrackingId: string;
  OrderMerchantReference: string;
}
