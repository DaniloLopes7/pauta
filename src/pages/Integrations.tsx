import { GoogleCalendarCard } from "../components/integrations/GoogleCalendarCard";
import { GoogleIaCard } from "../components/integrations/GoogleIaCard";
import { PageHeader } from "../components/PageHeader";
import type { StudentData } from "../types";

type IntegrationsProps = {
  data: StudentData | null;
  now: Date;
};

export function Integrations({ data, now }: IntegrationsProps) {
  return (
    <div className="d-page">
      <PageHeader
        eyebrow="Conecte serviços à Pauta"
        title="Integrações"
        showRefresh={false}
      />

      <div className="integrations-list">
        <GoogleCalendarCard data={data} now={now} />
        <GoogleIaCard />
      </div>
    </div>
  );
}
