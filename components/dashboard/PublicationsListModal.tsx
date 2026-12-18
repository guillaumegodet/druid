import React, { useState } from 'react';
import { ArrowUpRight, X } from 'lucide-react';
import { Trans, useLingui } from '@lingui/react/macro';
import { DashboardDataset } from './types';
import { YearRange } from './overviewAggregates';
import { PubFilters } from './publicationFilters';
import { PublicationsListTab } from './PublicationsListTab';
import { Dialog, DialogContent } from '../ui/dialog';

/**
 * Drill-down from a chart (onOpenList): the pre-filtered publication list opens over the
 * current tab, SciVal-style, instead of switching to « Liste des publications ».
 * Its filters are local to the modal; « Open in the tab » hands them over to the tab.
 */
export const PublicationsListModal: React.FC<{
  dataset: DashboardDataset;
  range: YearRange;
  initialFilters: PubFilters;
  onClose: () => void;
  onOpenInTab: (filters: PubFilters) => void;
}> = ({ dataset, range, initialFilters, onClose, onOpenInTab }) => {
  const { t } = useLingui();
  const [filters, setFilters] = useState<PubFilters>(initialFilters);

  // Escape closes the modal only, not the full-screen chart underneath (EChartCard listens to Escape too).

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent variant="bare" className="glass-card-strong max-w-6xl max-h-[90vh] overflow-y-auto bg-white/95 dark:bg-[#33312c]" aria-label={t`Publication list`}>
        <PublicationsListTab
          dataset={dataset}
          range={range}
          filters={filters}
          onFiltersChange={setFilters}
          embedded
          headerActions={
            <>
              <button
                type="button"
                onClick={() => onOpenInTab(filters)}
                title={t`Open in the « Publication list » tab`}
                className="btn-pill px-3 py-1.5 text-[13px]"
              >
                <ArrowUpRight className="w-4 h-4" /> <Trans>Open in the tab</Trans>
              </button>
              <button
                type="button"
                onClick={onClose}
                aria-label={t`Close`}
                className="p-1.5 rounded-lg hover:bg-ink/5 dark:hover:bg-white/10"
              >
                <X className="w-5 h-5" />
              </button>
            </>
          }
        />
      </DialogContent>
    </Dialog>
  );
};
