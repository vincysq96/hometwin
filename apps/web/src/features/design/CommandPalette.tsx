import * as Dialog from '@radix-ui/react-dialog';
import { Search } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { filterCommands, type Command } from './commands';

/**
 * Command palette (M7): a modal combobox listing every action, room and page by name. Arrow keys
 * move, Enter runs, Esc closes. Loaded on first use, so it stays out of the initial bundle.
 */
export default function CommandPalette({
  open,
  onOpenChange,
  commands,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  commands: readonly Command[];
}) {
  const { t } = useTranslation();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const listId = useId();
  const shown = useMemo(() => filterCommands(commands, query), [commands, query]);
  const current = Math.min(active, Math.max(0, shown.length - 1));

  const run = (c: Command | undefined) => {
    if (!c) return;
    onOpenChange(false);
    setQuery('');
    c.run();
  };

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(o) => {
        onOpenChange(o);
        if (!o) setQuery('');
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="overlay" />
        <Dialog.Content className="palette" aria-describedby={undefined}>
          <Dialog.Title className="visually-hidden">{t('shell.commandsLabel')}</Dialog.Title>
          <div className="palette-search">
            <Search aria-hidden size={18} />
            <input
              role="combobox"
              aria-expanded
              aria-controls={listId}
              aria-autocomplete="list"
              aria-label={t('shell.commandsHint')}
              aria-activedescendant={shown[current] ? `${listId}-${String(current)}` : undefined}
              placeholder={t('shell.commandsHint')}
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setActive(0);
              }}
              onKeyDown={(e) => {
                const n = Math.max(1, shown.length);
                if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  setActive((current + 1) % n);
                } else if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  setActive((current - 1 + n) % n);
                } else if (e.key === 'Enter') {
                  e.preventDefault();
                  run(shown[current]);
                }
              }}
            />
            <kbd>Esc</kbd>
          </div>
          <div id={listId} role="listbox" aria-label={t('shell.commands')} className="palette-list">
            {shown.length === 0 && <p className="palette-empty">{t('shell.commandsEmpty')}</p>}
            {shown.map((c, i) => (
              // Keyboard use goes through the combobox (aria-activedescendant); the pointer here.
              // eslint-disable-next-line jsx-a11y/click-events-have-key-events
              <div
                key={c.id}
                id={`${listId}-${String(i)}`}
                role="option"
                aria-selected={i === current}
                tabIndex={-1}
                className="palette-item"
                onPointerMove={() => {
                  setActive(i);
                }}
                onClick={() => {
                  run(c);
                }}
              >
                <span>{c.label}</span>
                <span className="palette-group">{c.group}</span>
              </div>
            ))}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
