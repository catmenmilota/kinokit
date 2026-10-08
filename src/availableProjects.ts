import { useEffect, useState } from 'react';
import { roomPath, sharingRequest, type Access } from './sharing';

export function useRememberSharedProject(access: Access | undefined, accountId?: string) {
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true; setError('');
    if (access?.token && accountId) {
      void sharingRequest(`${roomPath(access)}/bookmark`, access, 'POST', {}).catch(reason => {
        if (active) setError(`Не удалось добавить проект в «Доступные мне»: ${reason instanceof Error ? reason.message : String(reason)}`);
      });
    }
    return () => { active = false; };
  }, [access?.roomId, access?.token, accountId, attempt]);
  return { error, retry: () => setAttempt(value => value + 1) };
}
