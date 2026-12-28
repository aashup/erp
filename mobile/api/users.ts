import api from '@/lib/axios';
import type { ApiResponse, PaginatedResponse, User } from '@/types';

/** `password` is only ever sent. When it is left out of a new user, the API makes one. */
export type UserInput = Partial<User> & { password?: string };

export const usersApi = {
  list: (params?: Record<string, string>) =>
    api.get<PaginatedResponse<User>>('/users', { params }),

  get: (id: string) => api.get<ApiResponse<User>>(`/users/${id}`),

  create: (data: UserInput) =>
    api.post<ApiResponse<User> & { temporary_password?: string }>('/users', data),

  update: (id: string, data: UserInput) =>
    api.put<ApiResponse<User>>(`/users/${id}`, data),

  delete: (id: string) => api.delete(`/users/${id}`),

  impersonate: (userId: string) =>
    api.post<{ message: string; data: { token: string; user: User; permissions: string[] } }>(
      `/admin/impersonate/${userId}`
    ),

  revokeImpersonation: (userId: string) =>
    api.delete(`/admin/impersonate/${userId}`),
};
