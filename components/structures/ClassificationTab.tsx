import React from 'react';
import { Activity, Hash } from 'lucide-react';
import { Structure, StructureMission } from '../../types';
import { Trans, useLingui } from '@lingui/react/macro';
import { MISSION_LABELS } from '../../lib/structureLabels';
import { Input } from '../ui/input';
import { NativeSelect } from '../ui/native-select';
import { Textarea } from '../ui/textarea';
import { SectionLabel } from '../ui/section-label';

interface ClassificationTabProps {
  structure: Structure;
  onUpdateField: (field: keyof Structure, value: any) => void;
}

const labelClass = "block text-[11px] font-semibold text-muted-foreground mb-1";

export const ClassificationTab: React.FC<ClassificationTabProps> = ({
  structure,
  onUpdateField
}) => {
  const { t } = useLingui();
  const missionOptions = Object.values(StructureMission).map((m) => (
    <option key={m} value={m}>{t(MISSION_LABELS[m])}</option>
  ));
  return (
    <div className="space-y-10 animate-in fade-in duration-300">
       <div className="grid grid-cols-1 md:grid-cols-2 gap-10">
          <div className="space-y-6">
             <div className="flex items-center gap-3 pb-3 border-b border-border">
               <Activity className="w-5 h-5 text-muted-foreground" />
               <SectionLabel as="h3"><Trans>Missions</Trans></SectionLabel>
             </div>
             <div className="space-y-4">
               <div>
                 <label className={labelClass}><Trans>Primary mission</Trans></label>
                 <NativeSelect
                    value={structure.primaryMission}
                    onChange={(e) => onUpdateField('primaryMission', e.target.value)}
                 >
                    {missionOptions}
                 </NativeSelect>
               </div>
               <div>
                 <label className={labelClass}><Trans>Secondary mission</Trans></label>
                 <NativeSelect
                    value={structure.secondaryMission || ''}
                    onChange={(e) => onUpdateField('secondaryMission', e.target.value || null)}
                 >
                    <option value="">{t({ message: `— None —`, context: "feminine" })}</option>
                    {missionOptions}
                 </NativeSelect>
               </div>
               <div>
                 <label className={labelClass}><Trans>Campus</Trans></label>
                 <Input
                    value={structure.campus || ''}
                    onChange={(e) => onUpdateField('campus', e.target.value)}
                    placeholder={t`e.g. Lombarderie campus`}
                 />
               </div>
             </div>
          </div>

          <div className="space-y-6">
             <div className="flex items-center gap-3 pb-3 border-b border-border">
               <Hash className="w-5 h-5 text-muted-foreground" />
               <SectionLabel as="h3"><Trans>Topics</Trans></SectionLabel>
             </div>
             <div className="space-y-4">
               <div>
                 <label className={labelClass}><Trans>ERC panel</Trans></label>
                 <Input
                    value={structure.ercField || ''}
                    onChange={(e) => onUpdateField('ercField', e.target.value)}
                    placeholder={t`e.g. PE6`}
                 />
               </div>
               <div>
                 <label className={labelClass}><Trans>HCÉRES research areas</Trans></label>
                 <Textarea
                    value={structure.hceresAreas || ''}
                    onChange={(e) => onUpdateField('hceresAreas', e.target.value)}
                    rows={3}
                    placeholder={t`e.g. ST6 | SHS5`}
                 />
               </div>
             </div>
          </div>
       </div>
    </div>
  );
};
