import React, { useEffect, useRef, useState } from 'react';
import { Trans, useLingui } from '@lingui/react/macro';
import { ArrowLeft, Download, Moon, MoreHorizontal, Pencil, Plus, Sun, Trash2, X } from 'lucide-react';
import { cn } from '../../lib/utils';
import { vizTheme } from '../dashboard/palette';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogTitle } from '../ui/alert-dialog';
import { Badge } from '../ui/badge';
import { Button, buttonVariants } from '../ui/button';
import { Card } from '../ui/card';
import { Checkbox } from '../ui/checkbox';
import { Combobox, ComboboxContent, ComboboxEmpty, ComboboxInput, ComboboxItem, ComboboxList, ComboboxTrigger } from '../ui/combobox';
import { Dialog, DialogContent, DialogTitle } from '../ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '../ui/dropdown-menu';
import { Input } from '../ui/input';
import { NativeSelect } from '../ui/native-select';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover';
import { SectionLabel } from '../ui/section-label';
import { Separator } from '../ui/separator';
import { Spinner } from '../ui/spinner';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../ui/tabs';
import { Textarea } from '../ui/textarea';
import { Tooltip } from '../ui/tooltip';

/**
 * /design page: the design system as it is in the code — colors of styles/tokens.css and index.css, type,
 * and every component of components/ui/ in its variants, in light and dark mode. No data and no login of
 * its own (index.tsx mounts it before Keycloak, like /embed; the Node server still asks for a session).
 */

type ButtonVariant = NonNullable<React.ComponentProps<typeof Button>['variant']>;
type ButtonSize = NonNullable<React.ComponentProps<typeof Button>['size']>;
type BadgeVariant = NonNullable<React.ComponentProps<typeof Badge>['variant']>;

const BUTTON_VARIANTS: ButtonVariant[] = ['default', 'primary', 'accent', 'success', 'ghost', 'ghost-destructive', 'destructive', 'destructive-solid', 'link'];
const BUTTON_SIZES: ButtonSize[] = ['lg', 'default', 'sm', 'xs'];
const BADGE_VARIANTS: BadgeVariant[] = ['success', 'warning', 'destructive', 'info', 'neutral', 'empty'];
const ID_BADGES: [BadgeVariant, string][] = [['orcid', 'ORCID'], ['hal', 'HAL'], ['idref', 'IdRef'], ['scopus', 'Scopus']];

const SEMANTIC_VARS = [
  'background', 'foreground', 'foreground-secondary', 'muted-foreground', 'muted', 'card', 'popover', 'primary',
  'primary-foreground', 'secondary', 'accent', 'accent-foreground', 'destructive', 'success', 'warning', 'link',
  'border', 'input', 'ring',
].map((n) => `--${n}`);

const RAW_VARS: Record<'inks' | 'creams' | 'night' | 'brand' | 'statuses', string[]> = {
  inks: ['ink', 'ink-800', 'ink-700', 'ink-600', 'ink-500', 'ink-400'],
  creams: ['paper', 'cream-50', 'cream-100', 'cream-200', 'cream-300', 'cream-350', 'cream-400', 'cream-500'],
  night: ['night-950', 'night-900', 'night-850', 'night-800', 'night-600', 'night-500', 'night-ink', 'night-ink-secondary', 'night-ink-muted'],
  brand: ['yellow', 'yellow-strong', 'yellow-pale', 'yellow-deep', 'violet', 'violet-light', 'violet-pale', 'violet-deep'],
  statuses: ['red', 'red-light', 'green', 'green-light', 'amber', 'amber-light'],
};

const ALL_VARS = [...SEMANTIC_VARS, ...Object.values(RAW_VARS).flat().map((n) => `--druid-${n}`)];

function readVars(): Record<string, string> {
  const style = getComputedStyle(document.documentElement);
  return Object.fromEntries(ALL_VARS.map((n) => [n, style.getPropertyValue(n).trim()]));
}

function Section({ id, title, intro, children }: { id: string; title: React.ReactNode; intro?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="scroll-mt-6 space-y-4">
      <div>
        <h2 id={`${id}-title`} className="font-disp text-2xl font-bold text-foreground">{title}</h2>
        {intro && <p className="mt-1 max-w-3xl text-sm text-foreground-secondary">{intro}</p>}
      </div>
      {children}
    </section>
  );
}

/** Name of a component or prop as written in the code (no small capitals). */
function CodeLabel({ children }: { children: React.ReactNode }) {
  return <code className="block text-xs font-semibold text-muted-foreground">{children}</code>;
}

/** A labelled specimen: its name (`code` when it is written as in the code) above what it draws. */
function Specimen({ label, code, className, children }: { label: string; code?: boolean; className?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-2">
      {code ? <CodeLabel>{label}</CodeLabel> : <SectionLabel>{label}</SectionLabel>}
      <div className={cn('flex flex-wrap items-center gap-3', className)}>{children}</div>
    </div>
  );
}

function Swatch({ name, value }: { name: string; value?: string }) {
  return (
    <div className="flex min-w-0 items-center gap-3">
      <span className="size-10 shrink-0 rounded-xl border border-border shadow-soft" style={{ background: value || `var(${name})` }} />
      <span className="min-w-0">
        <code className="block truncate text-xs font-semibold text-foreground">{name}</code>
        <span className="text-xs text-muted-foreground">{value}</span>
      </span>
    </div>
  );
}

const swatchGrid = 'grid grid-cols-[repeat(auto-fill,minmax(13rem,1fr))] gap-4';

const tabClass = 'pill px-4 py-2 text-sm text-foreground-secondary transition-colors hover:bg-white/70 data-active:bg-primary data-active:text-primary-foreground dark:hover:bg-white/10';

export const DesignPage: React.FC = () => {
  const { t } = useLingui();
  const [dark, setDark] = useState(() => {
    try {
      return localStorage.getItem('theme') === 'dark';
    } catch {
      return false;
    }
  });
  const [values, setValues] = useState<Record<string, string>>({});
  const [dialogOpen, setDialogOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [tab, setTab] = useState('first');
  const [checked, setChecked] = useState(true);
  const [discipline, setDiscipline] = useState<string | null>(null);
  const comboRef = useRef<HTMLButtonElement>(null);

  // The page's own switch: changes the class on <html> without touching the mode saved by the application
  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    setValues(readVars());
  }, [dark]);

  useEffect(() => {
    document.title = t`Druid design system`;
  }, [t]);

  const disciplines = [t`Biology`, t`Chemistry`, t`Computer science`, t`Economics`, t`History`, t`Law`, t`Mathematics`, t`Physics`];
  const rawGroups: [string, string[]][] = [
    [t`Inks`, RAW_VARS.inks],
    [t`Creams`, RAW_VARS.creams],
    [t`Night`, RAW_VARS.night],
    [t`Yellow and violet`, RAW_VARS.brand],
    [t`Statuses`, RAW_VARS.statuses],
  ];
  const sections: [string, string][] = [
    ['colors', t`Colors`],
    ['type', t`Typography`],
    ['buttons', t`Buttons`],
    ['badges', t`Badges`],
    ['fields', t`Fields`],
    ['surfaces', t`Surfaces`],
    ['overlays', t`Windows and panels`],
    ['tabs', t`Tabs`],
  ];
  const themeLabel = dark ? t`Light mode` : t`Dark mode`;

  return (
    <div className="mx-auto max-w-6xl space-y-12 px-5 py-8 md:px-8 md:py-12">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-center gap-4">
          <img src="/druid-logo.png" alt="" className="size-12 object-contain" />
          <div>
            <h1 className="font-disp text-4xl font-bold text-foreground">
              <Trans>Druid design system</Trans>
            </h1>
            <p className="mt-1 max-w-2xl text-sm text-foreground-secondary">
              <Trans>
                Colors, type and shared components of the interface, drawn from the code itself (styles/tokens.css,
                index.css, components/ui/). Switch the mode to check both themes.
              </Trans>
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <a href="/" className={buttonVariants({ variant: 'ghost', size: 'sm' })}>
            <ArrowLeft /> <Trans>Back to Druid</Trans>
          </a>
          <Tooltip label={themeLabel}>
            <Button size="icon" aria-label={themeLabel} onClick={() => setDark((d) => !d)}>
              {dark ? <Sun /> : <Moon />}
            </Button>
          </Tooltip>
        </div>
      </header>

      <nav aria-label={t`Sections`} className="flex flex-wrap gap-1.5">
        {sections.map(([id, label]) => (
          <a key={id} href={`#${id}`} className={cn(buttonVariants({ variant: 'ghost', size: 'sm' }))}>{label}</a>
        ))}
      </nav>

      <Section
        id="colors"
        title={<Trans>Colors</Trans>}
        intro={<Trans>Semantic colors follow the mode by themselves: write text-foreground or bg-card, never a dark: twin. The raw palette is written once, in styles/tokens.css, and shared with the help centre and the documentation site.</Trans>}
      >
        <Card className="space-y-6 p-5">
          <Specimen label={t`Semantic colors (current mode)`} className="block">
            <div className={swatchGrid}>
              {SEMANTIC_VARS.map((n) => <Swatch key={n} name={n} value={values[n]} />)}
            </div>
          </Specimen>
          <Separator />
          {rawGroups.map(([label, names]) => (
            <Specimen key={label} label={label} className="block">
              <div className={swatchGrid}>
                {names.map((n) => <Swatch key={n} name={`--druid-${n}`} value={values[`--druid-${n}`]} />)}
              </div>
            </Specimen>
          ))}
          <Separator />
          <Specimen label={t`Chart series (fixed order, checked for color blindness)`}>
            {vizTheme(dark ? 'dark' : 'light').series.map((c, i) => (
              <span key={c} className="flex items-center gap-2 text-xs text-muted-foreground">
                <span className="size-8 rounded-lg" style={{ background: c }} />
                {i + 1}
              </span>
            ))}
          </Specimen>
        </Card>
      </Section>

      <Section id="type" title={<Trans>Typography</Trans>} intro={<Trans>Schibsted Grotesk for headings and buttons (font-disp), Hanken Grotesk for body text (the default font).</Trans>}>
        <Card className="space-y-4 p-5">
          <p className="font-disp text-4xl font-bold text-foreground"><Trans>Page title</Trans></p>
          <p className="font-disp text-2xl font-bold text-foreground"><Trans>Section title</Trans></p>
          <p className="font-disp text-lg font-semibold text-foreground"><Trans>Card title</Trans></p>
          <SectionLabel><Trans>Block heading (SectionLabel)</Trans></SectionLabel>
          <p className="max-w-2xl text-sm text-foreground">
            <Trans>Body text in text-foreground. Secondary information goes in text-foreground-secondary or text-muted-foreground, both readable (contrast 4.5:1).</Trans>
          </p>
          <p className="text-sm text-foreground-secondary"><Trans>Secondary text (text-foreground-secondary)</Trans></p>
          <p className="text-xs text-muted-foreground"><Trans>Muted text (text-muted-foreground)</Trans></p>
          <p className="text-sm">
            <a href="#type" className="text-link underline-offset-4 hover:underline"><Trans>Link (text-link)</Trans></a>
          </p>
          <div className="flex flex-wrap gap-4 text-sm font-semibold">
            <span className="text-destructive"><Trans>Error (text-destructive)</Trans></span>
            <span className="text-warning"><Trans>Warning (text-warning)</Trans></span>
            <span className="text-success"><Trans>Success (text-success)</Trans></span>
          </div>
        </Card>
      </Section>

      <Section id="buttons" title={<Trans>Buttons</Trans>} intro={<Trans>One main action per screen (primary). A button that only shows an icon gets an aria-label and a Tooltip with the same text.</Trans>}>
        <Card className="space-y-6 p-5">
          {BUTTON_VARIANTS.map((v) => (
            <Specimen key={v} label={`variant="${v}"`} code>
              {BUTTON_SIZES.map((s) => (
                <Button key={s} variant={v} size={s}>
                  {s === 'lg' && <Plus />}
                  {s}
                </Button>
              ))}
              <Button variant={v} size="sm" disabled title={t`Disabled: the title says why`}>
                <Trans>disabled</Trans>
              </Button>
            </Specimen>
          ))}
          <Specimen label='size="icon" · size="icon-sm"' code>
            <Tooltip label={t`Edit`}>
              <Button size="icon" aria-label={t`Edit`}><Pencil /></Button>
            </Tooltip>
            <Tooltip label={t`Download`}>
              <Button size="icon" variant="primary" aria-label={t`Download`}><Download /></Button>
            </Tooltip>
            <Tooltip label={t`Close`}>
              <Button size="icon-sm" variant="ghost" aria-label={t`Close`}><X /></Button>
            </Tooltip>
            <Tooltip label={t`Remove`}>
              <Button size="icon-sm" variant="ghost-destructive" aria-label={t`Remove`}><Trash2 /></Button>
            </Tooltip>
          </Specimen>
        </Card>
      </Section>

      <Section id="badges" title={<Trans>Badges</Trans>}>
        <Card className="space-y-6 p-5">
          <Specimen label={t`Statuses`}>
            {BADGE_VARIANTS.map((v) => <Badge key={v} variant={v}>{v}</Badge>)}
          </Specimen>
          <Specimen label='size="sm"' code>
            {BADGE_VARIANTS.map((v) => <Badge key={v} variant={v} size="sm">{v}</Badge>)}
          </Specimen>
          <Specimen label={t`Identifiers`}>
            {ID_BADGES.map(([v, label]) => <Badge key={v} variant={v}>{label}</Badge>)}
          </Specimen>
          <Specimen label={t`Count and pill (index.css classes)`}>
            <span className="count-badge">42</span>
            <span className="pill bg-white/70 px-3 py-1 text-sm dark:bg-white/10">pill</span>
          </Specimen>
        </Card>
      </Section>

      <Section id="fields" title={<Trans>Fields</Trans>} intro={<Trans>Each field has a visible label or an aria-label. A field in error carries aria-invalid.</Trans>}>
        <Card className="grid gap-5 p-5 md:grid-cols-2">
          <label className="space-y-1.5">
            <CodeLabel>Input</CodeLabel>
            <Input placeholder={t`Last name`} />
          </label>
          <label className="space-y-1.5">
            <CodeLabel>NativeSelect</CodeLabel>
            <NativeSelect defaultValue="b">
              <option value="a">{t`Present`}</option>
              <option value="b">{t`Leaving`}</option>
              <option value="c">{t`Left`}</option>
            </NativeSelect>
          </label>
          <label className="space-y-1.5">
            <CodeLabel>aria-invalid</CodeLabel>
            <Input aria-invalid defaultValue="0000-0000" />
          </label>
          <label className="space-y-1.5">
            <CodeLabel>disabled</CodeLabel>
            <Input disabled defaultValue={t`Read only`} />
          </label>
          <label className="space-y-1.5 md:col-span-2">
            <CodeLabel>Textarea</CodeLabel>
            <Textarea rows={3} placeholder={t`Comment`} />
          </label>
          <label className="flex items-center gap-2 text-sm font-semibold text-foreground">
            <Checkbox checked={checked} onCheckedChange={setChecked} />
            Checkbox
          </label>
        </Card>
      </Section>

      <Section id="surfaces" title={<Trans>Surfaces</Trans>}>
        <div className="grid gap-5 md:grid-cols-3">
          <Card className="space-y-2 p-5">
            <CodeLabel>Card</CodeLabel>
            <p className="text-sm text-foreground-secondary"><Trans>Glass card, the default surface of a block.</Trans></p>
          </Card>
          <Card variant="strong" className="space-y-2 p-5">
            <CodeLabel>{'Card variant="strong"'}</CodeLabel>
            <p className="text-sm text-foreground-secondary"><Trans>More opaque, for the navigation and key figures.</Trans></p>
          </Card>
          <Card className="space-y-3 p-5">
            <CodeLabel>Separator · Spinner</CodeLabel>
            <Separator />
            <p className="flex items-center gap-2 text-sm text-foreground-secondary"><Spinner /> <Trans>Loading…</Trans></p>
          </Card>
        </div>
      </Section>

      <Section id="overlays" title={<Trans>Windows and panels</Trans>} intro={<Trans>Drawn by Base UI: focus kept inside and given back to the button, Escape closes. A list of actions is a menu; a panel of fields is a popover.</Trans>}>
        <Card className="flex flex-wrap items-center gap-3 p-5">
          <Button onClick={() => setDialogOpen(true)}>Dialog</Button>
          <Button variant="destructive" onClick={() => setConfirmOpen(true)}>AlertDialog</Button>
          <DropdownMenu>
            <DropdownMenuTrigger className={buttonVariants()}>
              DropdownMenu <MoreHorizontal />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-48">
              <DropdownMenuItem><Pencil /> <Trans>Edit</Trans></DropdownMenuItem>
              <DropdownMenuItem><Download /> <Trans>Download</Trans></DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive"><Trash2 /> <Trans>Delete</Trans></DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <Popover>
            <PopoverTrigger className={buttonVariants()}>Popover</PopoverTrigger>
            <PopoverContent className="w-72 space-y-3 p-4">
              <SectionLabel><Trans>Filters</Trans></SectionLabel>
              <Input aria-label={t`Search`} placeholder={t`Search`} />
              <label className="flex items-center gap-2 text-sm font-semibold text-foreground">
                <Checkbox defaultChecked /> <Trans>Present only</Trans>
              </label>
            </PopoverContent>
          </Popover>
          <Combobox items={disciplines} value={discipline} onValueChange={setDiscipline}>
            <ComboboxTrigger ref={comboRef} className={buttonVariants()}>
              {discipline ?? 'Combobox'}
            </ComboboxTrigger>
            <ComboboxContent anchor={comboRef}>
              <ComboboxInput placeholder={t`Search…`} aria-label={t`Search a discipline`} />
              <ComboboxEmpty><Trans>No match.</Trans></ComboboxEmpty>
              <ComboboxList>{(d: string) => <ComboboxItem key={d} value={d}>{d}</ComboboxItem>}</ComboboxList>
            </ComboboxContent>
          </Combobox>
          <Tooltip label={t`A tooltip names an icon button`}>
            <Button size="icon" aria-label={t`A tooltip names an icon button`}><Pencil /></Button>
          </Tooltip>
        </Card>
      </Section>

      <Section id="tabs" title={<Trans>Tabs</Trans>} intro={<Trans>Arrows move between the tabs; Enter or a click selects one. Each screen keeps its own tab style.</Trans>}>
        <Card className="space-y-4 p-5">
          <Tabs value={tab} onValueChange={(v) => setTab(String(v))}>
            <TabsList aria-label={t`Example tabs`} className="flex flex-wrap gap-1.5">
              <TabsTrigger value="first" className={tabClass}><Trans>Overview</Trans></TabsTrigger>
              <TabsTrigger value="second" className={tabClass}><Trans>Publications</Trans></TabsTrigger>
              <TabsTrigger value="third" className={tabClass}><Trans>Collaborations</Trans></TabsTrigger>
            </TabsList>
            <TabsContent value={tab} className="pt-4 text-sm text-foreground-secondary">
              <Trans>Content of the selected tab.</Trans>
            </TabsContent>
          </Tabs>
        </Card>
      </Section>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-md space-y-4 p-6">
          <DialogTitle><Trans>Window title</Trans></DialogTitle>
          <p className="text-sm text-foreground-secondary">
            <Trans>The panel window of most dialogs. Escape or a click outside closes it.</Trans>
          </p>
          <div className="flex justify-end">
            <Button variant="primary" size="sm" onClick={() => setDialogOpen(false)}><Trans>Close</Trans></Button>
          </div>
        </DialogContent>
      </Dialog>

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogTitle><Trans>Delete the group?</Trans></AlertDialogTitle>
          <AlertDialogDescription><Trans>The user has to answer: a click outside does not close this window.</Trans></AlertDialogDescription>
          <AlertDialogFooter>
            <AlertDialogCancel><Trans>Cancel</Trans></AlertDialogCancel>
            <AlertDialogAction variant="destructive-solid" onClick={() => setConfirmOpen(false)}><Trans>Delete</Trans></AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};
