import type {
  ApiErrorBody,
  OrderDetailDto,
  OrderStatus,
  PaginatedOrdersDto,
  Provider,
  UserDto,
} from '../types/api';

export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly details: Array<{ path?: string; message?: string }>;

  constructor(
    status: number,
    code: string,
    message: string,
    details: Array<{ path?: string; message?: string }> = [],
  ) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

async function requestJson<T>(
  url: string,
  options: RequestInit = {},
  token?: string | null,
): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const response = await fetch(url, {
    ...options,
    headers,
  });

  const contentType = response.headers.get('content-type') ?? '';
  const data = contentType.includes('application/json')
    ? await response.json()
    : null;

  if (!response.ok) {
    const errBody = data as ApiErrorBody | null;
    if (errBody?.error) {
      throw new ApiClientError(
        response.status,
        errBody.error.code,
        errBody.error.message,
        errBody.error.details ?? [],
      );
    }
    throw new ApiClientError(
      response.status,
      'HTTP_ERROR',
      `Request failed with status ${response.status}`,
    );
  }

  return data as T;
}

export const apiClient = {
  login(email: string, password: string) {
    return requestJson<{ user: UserDto; token: string }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
  },

  logout(token: string) {
    return requestJson<{ success: boolean }>(
      '/api/auth/logout',
      { method: 'POST' },
      token,
    );
  },

  listOrders(
    token: string,
    params: {
      status?: OrderStatus;
      provider?: Provider;
      page?: number;
      pageSize?: number;
    } = {},
  ) {
    const search = new URLSearchParams();
    if (params.status) search.set('status', params.status);
    if (params.provider) search.set('provider', params.provider);
    if (params.page) search.set('page', String(params.page));
    if (params.pageSize) search.set('pageSize', String(params.pageSize));
    const qs = search.toString();
    return requestJson<PaginatedOrdersDto>(
      `/api/orders${qs ? `?${qs}` : ''}`,
      { method: 'GET' },
      token,
    );
  },

  getOrder(token: string, orderId: string) {
    return requestJson<{ order: OrderDetailDto }>(
      `/api/orders/${encodeURIComponent(orderId)}`,
      { method: 'GET' },
      token,
    );
  },

  createOrder(
    token: string,
    payload: { domain: string; provider: Provider; mailboxCount: number },
    idempotencyKey: string,
  ) {
    return requestJson<{ order: OrderDetailDto; idempotentReplay: boolean }>(
      '/api/orders',
      {
        method: 'POST',
        headers: {
          'Idempotency-Key': idempotencyKey,
        },
        body: JSON.stringify(payload),
      },
      token,
    );
  },

  retryOrder(token: string, orderId: string) {
    return requestJson<{ order: OrderDetailDto }>(
      `/api/orders/${encodeURIComponent(orderId)}/retry`,
      { method: 'POST' },
      token,
    );
  },

  processOrder(token: string, orderId: string) {
    return requestJson<{
      order: OrderDetailDto;
      processing: { state: 'processed' | 'not_ready' | 'busy'; hasMore: boolean };
    }>(
      `/api/orders/${encodeURIComponent(orderId)}/process`,
      { method: 'POST' },
      token,
    );
  },
};
