import { deleteAccount } from '@hometwin/api-client';
import * as Dialog from '@radix-ui/react-dialog';
import { useQueryClient } from '@tanstack/react-query';
import { useState, type SyntheticEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { unwrap } from '../../lib/api';

export const EXPORT_URL = '/api/v1/account/export';

/**
 * "Your data" (GDPR): download everything as a ZIP, or erase the account. Erasure asks the user
 * to type a word in their language; the API additionally requires a fixed confirmation phrase.
 */
export function AccountData({
  onDeleted = () => {
    window.location.assign('/');
  },
}: {
  onDeleted?: () => void;
}) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const word = t('account.confirmWord');
  const confirmed = typed.trim().toLowerCase() === word.toLowerCase();

  const submit = async (e: SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!confirmed) return;
    setBusy(true);
    setFailed(false);
    try {
      unwrap(await deleteAccount({ body: { confirm: 'delete my account' } }));
      qc.clear();
      onDeleted();
    } catch {
      setFailed(true);
      setBusy(false);
    }
  };

  return (
    <section className="account-data" aria-labelledby="account-title">
      <h2 id="account-title">{t('account.title')}</h2>
      <p className="hint">{t('account.body')}</p>
      <p className="actions">
        <a className="button secondary" href={EXPORT_URL} download>
          {t('account.export')}
        </a>
        <Dialog.Root
          open={open}
          onOpenChange={(o) => {
            setOpen(o);
            setTyped('');
            setFailed(false);
          }}
        >
          <Dialog.Trigger asChild>
            <button type="button" className="button danger">
              {t('account.delete')}
            </button>
          </Dialog.Trigger>
          <Dialog.Portal>
            <Dialog.Overlay className="dialog-overlay" />
            <Dialog.Content className="dialog">
              <Dialog.Title>{t('account.deleteTitle')}</Dialog.Title>
              <Dialog.Description>{t('account.deleteBody')}</Dialog.Description>
              <form onSubmit={(e) => void submit(e)}>
                <label htmlFor="confirm-delete">{t('account.typeToConfirm', { word })}</label>
                <input
                  id="confirm-delete"
                  value={typed}
                  autoComplete="off"
                  onChange={(e) => {
                    setTyped(e.target.value);
                  }}
                />
                {failed && (
                  <p role="alert" className="error">
                    {t('account.deleteFailed')}
                  </p>
                )}
                <div className="dialog-actions">
                  <Dialog.Close asChild>
                    <button type="button" className="button secondary">
                      {t('homes.cancel')}
                    </button>
                  </Dialog.Close>
                  <button type="submit" className="button danger" disabled={!confirmed || busy}>
                    {t('account.deleteForever')}
                  </button>
                </div>
              </form>
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
      </p>
    </section>
  );
}
