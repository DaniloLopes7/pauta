import type { Screen } from "../lib/academic";

type PageSkeletonProps = {
  screen: Screen;
};

function Line({ w, h = 12 }: { w: string; h?: number }) {
  return <span className="d-skl" style={{ width: w, height: h }} />;
}

function CardBlock({ lines = 3, tall }: { lines?: number; tall?: boolean }) {
  return (
    <div className="d-card d-skc" style={tall ? { minHeight: 220 } : undefined}>
      <Line w="38%" h={16} />
      {Array.from({ length: lines }, (_, index) => (
        <Line key={index} w={index % 2 === 0 ? "92%" : "74%"} />
      ))}
    </div>
  );
}

export function PageSkeleton({ screen }: PageSkeletonProps) {
  const dashboard = screen === "inicio";
  return (
    <div className="d-page d-sk-page" aria-busy="true" role="status">
      <span className="d-sr">Carregando seus dados</span>
      <div className="d-sk-head">
        <Line w="120px" h={12} />
        <Line w="min(260px,60%)" h={30} />
        <Line w="min(380px,80%)" h={12} />
      </div>
      {dashboard ? (
        <div className="d-sk-grid">
          <div className="d-sk-stack">
            <div className="d-card d-skc d-sk-hero">
              <Line w="30%" h={12} />
              <Line w="55%" h={28} />
              <Line w="40%" />
              <div className="d-sk-row">
                <Line w="110px" h={36} />
                <Line w="90px" h={36} />
              </div>
            </div>
            <CardBlock lines={4} tall />
            <CardBlock lines={3} />
          </div>
          <div className="d-sk-stack">
            <CardBlock lines={2} />
            <CardBlock lines={5} tall />
            <CardBlock lines={3} />
          </div>
        </div>
      ) : (
        <>
          <div className="d-card d-skc d-sk-stats">
            {Array.from({ length: 3 }, (_, index) => (
              <div key={index} className="d-sk-stat">
                <Line w="50%" />
                <Line w="40%" h={26} />
              </div>
            ))}
          </div>
          <div className="d-card d-skc">
            {Array.from({ length: 5 }, (_, index) => (
              <div key={index} className="d-sk-line">
                <Line w="28%" h={14} />
                <Line w="46%" />
                <Line w="12%" h={14} />
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
