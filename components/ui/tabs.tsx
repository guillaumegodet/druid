import { Tabs as TabsPrimitive } from '@base-ui/react/tabs';
import { cn } from '../../lib/utils';

/**
 * Tabs drawn by Base UI: role tablist / tab / tabpanel, the left and right arrows move between the tabs,
 * Home and End jump to the ends, and only the selected tab is in the Tab order. A tab is selected by a click,
 * Enter or Space (not by the arrows alone: some tabs load data). Controlled by the page, which keeps its
 * own state or URL parameter:
 *
 *   <Tabs value={tab} onValueChange={setTab}>
 *     <TabsList aria-label="…" className="flex gap-1.5">
 *       <TabsTrigger value="list" className={pillClass(tab === 'list')}>List</TabsTrigger> …
 *     </TabsList>
 *     <TabsContent value={tab}>…the selected tab's content…</TabsContent>
 *
 * The visual style stays with each screen for now (pills, underlines); the selected tab carries
 * `data-active`. TabsContent is optional: a page whose content lives far from its tab bar can leave it out.
 */
type TabsProps = Omit<TabsPrimitive.Root.Props, 'className'> & { className?: string };

function Tabs({ className, ...props }: TabsProps) {
  return <TabsPrimitive.Root data-slot="tabs" className={className} {...props} />;
}

type TabsListProps = Omit<TabsPrimitive.List.Props, 'className'> & { className?: string };

function TabsList({ className, ...props }: TabsListProps) {
  return <TabsPrimitive.List data-slot="tabs-list" className={className} {...props} />;
}

type TabsTriggerProps = Omit<TabsPrimitive.Tab.Props, 'className'> & { className?: string };

function TabsTrigger({ className, ...props }: TabsTriggerProps) {
  return <TabsPrimitive.Tab data-slot="tabs-trigger" className={className} {...props} />;
}

type TabsContentProps = Omit<TabsPrimitive.Panel.Props, 'className'> & { className?: string };

function TabsContent({ className, ...props }: TabsContentProps) {
  return <TabsPrimitive.Panel data-slot="tabs-content" className={cn('outline-hidden', className)} {...props} />;
}

export { Tabs, TabsContent, TabsList, TabsTrigger };
