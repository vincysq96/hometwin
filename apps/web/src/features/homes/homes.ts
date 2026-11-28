import { createHome, listHomes, type HomeOut } from '@hometwin/api-client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { unwrap } from '../../lib/api';

export const homesQueryKey = ['homes'] as const;

export function useHomes(enabled: boolean) {
  return useQuery({
    queryKey: homesQueryKey,
    queryFn: async (): Promise<HomeOut[]> => unwrap(await listHomes()),
    enabled,
  });
}

export function useCreateHome() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (name: string): Promise<HomeOut> =>
      unwrap(await createHome({ body: { name } })),
    onSuccess: () => qc.invalidateQueries({ queryKey: homesQueryKey }),
  });
}
