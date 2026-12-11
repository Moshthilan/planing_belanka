export type TourStatus = 'draft' | 'planning' | 'confirmed' | 'completed' | 'cancelled';
export type ItemKind = 'stay' | 'activity' | 'transfer' | 'meal' | 'other';
export type ResourceType = 'guide' | 'driver' | 'vehicle' | 'other';

export type Tour = {
  id: string;
  reference: string;
  clientName: string;
  pax: number;
  startDate: string;
  endDate: string;
  status: TourStatus;
  contactPhone: string | null;
  contactEmail: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
};

export type PlanItem = {
  id: string;
  tourId: string;
  kind: ItemKind;
  title: string;
  location: string | null;
  startsAt: string;
  endsAt: string;
  confirmationRef: string | null;
  notes: string | null;
};

export type Assignment = {
  id: string;
  tourId: string;
  resourceId: string;
  resourceName: string;
  resourceType: ResourceType;
  startDate: string | null;
  endDate: string | null;
  notes: string | null;
};

export type Conflict = {
  code: 'TOUR_OVERLAP' | 'STAY_OVERLAP' | 'ITEM_OVERLAP' | 'OUTSIDE_TOUR_DATES' | 'RESOURCE_DOUBLE_BOOKED';
  message: string;
  tourId: string;
  itemId?: string;
  assignmentId?: string;
  relatedTourId?: string;
  relatedItemId?: string;
  resourceId?: string;
};

export type Override = {
  id: string;
  entity: string;
  reason: string;
  conflicts: Conflict[];
  userName: string | null;
  createdAt: string;
};

export type TourDetail = {
  tour: Tour;
  items: PlanItem[];
  assignments: Assignment[];
  conflicts: Conflict[];
  overrides: Override[];
};

export type Resource = {
  id: string;
  name: string;
  type: ResourceType;
  phone: string | null;
  notes: string | null;
  active: boolean;
};

export type User = { id: string; email: string; name: string; role: 'admin' | 'staff'; active: boolean; createdAt: string };
export type Me = Pick<User, 'id' | 'email' | 'name' | 'role'>;
export type ApiKey = {
  id: string;
  name: string;
  prefix: string;
  scopes: string[];
  lastUsedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
};

export type OverrideArg = { reason: string } | undefined;

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public conflicts: Conflict[] = [],
  ) {
    super(message);
  }
  get isConflict() {
    return this.status === 409 && this.code === 'SCHEDULE_CONFLICT';
  }
}

/** Called when the session has expired, so the app can show the login page. */
let onUnauthorized: () => void = () => {};
export const setUnauthorizedHandler = (fn: () => void) => {
  onUnauthorized = fn;
};

export async function api<T = unknown>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`/api/v1${path}`, {
    method,
    credentials: 'same-origin',
    headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && !path.startsWith('/auth/login')) onUnauthorized();
    throw new ApiError(res.status, data.error ?? 'ERROR', data.message ?? res.statusText, data.conflicts ?? []);
  }
  return data as T;
}

const qs = (params: Record<string, string | undefined>) => {
  const s = new URLSearchParams(Object.entries(params).filter(([, v]) => v) as [string, string][]).toString();
  return s ? `?${s}` : '';
};

export const Api = {
  me: () => api<Me>('GET', '/auth/me'),
  login: (email: string, password: string) => api<Me>('POST', '/auth/login', { email, password }),
  logout: () => api('POST', '/auth/logout'),

  tours: (p: { from?: string; to?: string; q?: string; status?: string } = {}) =>
    api<{ data: (Tour & { itemCount: number })[]; total: number }>('GET', `/tours${qs({ ...p, limit: '500' })}`),
  tour: (id: string) => api<TourDetail>('GET', `/tours/${id}`),
  createTour: (body: Partial<Tour>, override?: OverrideArg) => api<Tour>('POST', '/tours', { ...body, override }),
  updateTour: (id: string, body: Partial<Tour>, override?: OverrideArg) =>
    api<Tour>('PATCH', `/tours/${id}`, { ...body, override }),
  deleteTour: (id: string) => api('DELETE', `/tours/${id}`),

  addItem: (tourId: string, body: Partial<PlanItem>, override?: OverrideArg) =>
    api<PlanItem>('POST', `/tours/${tourId}/items`, { ...body, override }),
  updateItem: (tourId: string, id: string, body: Partial<PlanItem>, override?: OverrideArg) =>
    api<PlanItem>('PATCH', `/tours/${tourId}/items/${id}`, { ...body, override }),
  deleteItem: (tourId: string, id: string) => api('DELETE', `/tours/${tourId}/items/${id}`),

  addAssignment: (
    tourId: string,
    body: { resourceId: string; startDate?: string | null; endDate?: string | null; notes?: string | null },
    override?: OverrideArg,
  ) => api<Assignment>('POST', `/tours/${tourId}/assignments`, { ...body, override }),
  deleteAssignment: (tourId: string, id: string) => api('DELETE', `/tours/${tourId}/assignments/${id}`),

  schedule: (from: string, to: string) =>
    api<{ tours: (Tour & { items: PlanItem[]; assignments: Assignment[] })[] }>('GET', `/schedule${qs({ from, to })}`),
  conflicts: (from: string, to: string) => api<{ conflicts: Conflict[] }>('GET', `/conflicts${qs({ from, to })}`),

  resources: (includeInactive = false) =>
    api<Resource[]>('GET', `/resources${includeInactive ? '?includeInactive=true' : ''}`),
  createResource: (body: Partial<Resource>) => api<Resource>('POST', '/resources', body),
  updateResource: (id: string, body: Partial<Resource>) => api<Resource>('PATCH', `/resources/${id}`, body),
  deleteResource: (id: string) => api('DELETE', `/resources/${id}`),

  users: () => api<User[]>('GET', '/users'),
  createUser: (body: { email: string; name: string; password: string; role: string }) => api<User>('POST', '/users', body),
  updateUser: (id: string, body: Partial<User> & { password?: string }) => api<User>('PATCH', `/users/${id}`, body),
  deleteUser: (id: string) => api('DELETE', `/users/${id}`),

  apiKeys: () => api<ApiKey[]>('GET', '/api-keys'),
  createApiKey: (name: string, scopes: string[]) =>
    api<{ id: string; key: string; name: string; scopes: string[] }>('POST', '/api-keys', { name, scopes }),
  revokeApiKey: (id: string) => api('DELETE', `/api-keys/${id}`),
};
