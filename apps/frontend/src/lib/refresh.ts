import type { QueryClient } from '@tanstack/react-query';

/**
 * Every cached list that can show client-related records (clients, appointments, travel, tasks…).
 * Call after any save: a flight, task or payment appears on several pages, so refreshing only the
 * page you're on left the others showing old data. Lists not on screen are just marked stale.
 */
const CLIENT_DATA = ['client', 'clients', 'appointments', 'travel', 'dashboard', 'pending', 'tasks', 'documents', 'communications', 'treatments'];
export const refreshClientData = (qc: QueryClient) => CLIENT_DATA.forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
