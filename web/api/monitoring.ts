import type { DashboardResponse, HistoryResponse } from '../../shared/snapshots.ts';
import { get } from './client.ts';

export const fetchDashboard = () => get<DashboardResponse>('/api/dashboard');
export const fetchHistory = () => get<HistoryResponse>('/api/history');
