import {
  Fragment,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import type { Screen } from "../lib/academic";
import { useExit } from "../lib/hooks";
import { ThemeToggle } from "./ThemeToggle";
import {
  type ThemeId,
} from "../lib/theme";
import { BrandMark, BrandWordmark } from "./Brand";
import { Ic } from "./Ic";

type SidebarProps = {
  screen: Screen;
  onNavigate: (screen: Screen) => void;
  theme: ThemeId;
  onThemeChange: (theme: ThemeId) => void;
  profileName: string;
  profileInitials: string;
  alertCount: number;
  loggedIn: boolean;
  cookieCount: number;
  busy: string | null;
  collapsed: boolean;
  onToggleCollapse: () => void;
  onRefresh: () => void;
  onCheck: () => void;
  onLogin: () => void;
  onLogout: () => void;
  onClearData: () => void;
};

type NavItem = { id: Screen; label: string; icon: string };

const NAV_GROUPS: Array<{ label: string; items: NavItem[] }> = [
  {
    label: "Acadêmico",
    items: [
      { id: "inicio", label: "Início", icon: "home" },
      { id: "agenda", label: "Agenda", icon: "calendar" },
      { id: "faltas", label: "Faltas", icon: "check" },
      { id: "notas", label: "Notas", icon: "chart" },
      { id: "materiais", label: "Materiais", icon: "folder" },
    ],
  },
  {
    label: "Ferramentas",
    items: [
      { id: "chat", label: "Chat", icon: "chat" },
      { id: "anotacoes", label: "Anotações", icon: "notebook" },
      { id: "integracoes", label: "Integrações", icon: "plug" },
      { id: "configuracoes", label: "Configurações", icon: "gear" },
    ],
  },
];

const TAB_ITEMS: NavItem[] = [
  { id: "inicio", label: "Início", icon: "home" },
  { id: "agenda", label: "Agenda", icon: "calendar" },
  { id: "faltas", label: "Faltas", icon: "check" },
  { id: "notas", label: "Notas", icon: "chart" },
];

const MORE_ITEMS: NavItem[] = [
  { id: "materiais", label: "Materiais", icon: "folder" },
  { id: "chat", label: "Chat", icon: "chat" },
  { id: "anotacoes", label: "Anotações", icon: "notebook" },
  { id: "integracoes", label: "Integrações", icon: "plug" },
  { id: "configuracoes", label: "Configurações", icon: "gear" },
];

type Menu = "profile" | "more" | null;

export function Sidebar({
  screen,
  onNavigate,
  theme,
  onThemeChange,
  profileName,
  profileInitials,
  alertCount,
  loggedIn,
  cookieCount,
  busy,
  collapsed,
  onToggleCollapse,
  onRefresh,
  onCheck,
  onLogin,
  onLogout,
  onClearData,
}: SidebarProps) {
  const [menu, setMenu] = useState<Menu>(null);
  const navRef = useRef<HTMLDivElement>(null);
  const profilePop = useExit(menu === "profile");
  const morePop = useExit(menu === "more");

  const placeIndicator = useCallback(() => {
    const nav = navRef.current;
    if (!nav) {
      return;
    }
    const current = nav.querySelector<HTMLElement>('[aria-current="page"]');
    if (current) {
      nav.style.setProperty("--y", `${current.offsetTop}px`);
      nav.style.setProperty("--h", `${current.offsetHeight}px`);
      nav.style.setProperty("--o", "1");
    } else {
      nav.style.setProperty("--o", "0");
    }
  }, []);

  useLayoutEffect(() => {
    placeIndicator();
    const first = window.setTimeout(placeIndicator, 480);
    const second = window.setTimeout(placeIndicator, 900);
    window.addEventListener("resize", placeIndicator);
    return () => {
      window.clearTimeout(first);
      window.clearTimeout(second);
      window.removeEventListener("resize", placeIndicator);
    };
  }, [screen, collapsed, placeIndicator]);

  const firstCollapse = useRef(true);
  useLayoutEffect(() => {
    if (firstCollapse.current) {
      firstCollapse.current = false;
      return;
    }
    const nav = navRef.current;
    if (!nav) {
      return;
    }
    nav.dataset.track = "1";
    const started = performance.now();
    let frame = 0;
    const tick = () => {
      placeIndicator();
      if (performance.now() - started < 650) {
        frame = requestAnimationFrame(tick);
      } else {
        delete nav.dataset.track;
      }
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      delete nav.dataset.track;
    };
  }, [collapsed, placeIndicator]);

  useEffect(() => {
    if (!menu) {
      return;
    }
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as HTMLElement;
      if (
        !target.closest(".d-pop") &&
        !target.closest("[data-menu]") &&
        !target.closest(".d-sheetbox")
      ) {
        setMenu(null);
      }
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMenu(null);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [menu]);

  const profileStatus =
    busy === "data"
      ? "Atualizando…"
      : busy === "login"
        ? "Conectando…"
        : busy === "renew"
          ? "Renovando sessão…"
          : busy === "check"
            ? "Validando sessão…"
            : busy === "logout"
              ? "Saindo…"
              : busy === "clear"
                ? "Apagando dados…"
                : loggedIn
                  ? "Sessão ativa"
                  : cookieCount > 0
                    ? "Sessão expirada"
                    : "Sem sessão";

  const sessionItems: Array<{
    label: string;
    icon: string;
    action: () => void;
    danger?: boolean;
  }> = loggedIn
    ? [
        {
          label: busy === "data" ? "Atualizando…" : "Atualizar dados",
          icon: "refresh",
          action: onRefresh,
        },
        { label: "Validar sessão", icon: "shield", action: onCheck },
        { label: "Sair", icon: "logout", action: onLogout },
        {
          label:
            busy === "clear" ? "Apagando dados…" : "Sair e apagar dados locais",
          icon: "trash",
          action: onClearData,
          danger: true,
        },
      ]
    : [
        { label: "Entrar com Microsoft", icon: "lock", action: onLogin },
        ...(cookieCount > 0
          ? [{ label: "Validar sessão", icon: "shield", action: onCheck }]
          : []),
        {
          label: busy === "clear" ? "Apagando dados…" : "Apagar dados locais",
          icon: "trash",
          action: onClearData,
          danger: true,
        },
      ];

  useEffect(() => {
    if (!morePop.mounted) {
      return;
    }
    const root = document.documentElement;
    root.classList.add("d-lock");
    return () => root.classList.remove("d-lock");
  }, [morePop.mounted]);

  const tabIndex = TAB_ITEMS.some((item) => item.id === screen)
    ? TAB_ITEMS.findIndex((item) => item.id === screen)
    : MORE_ITEMS.some((item) => item.id === screen)
      ? TAB_ITEMS.length
      : -1;

  const go = (id: Screen) => {
    onNavigate(id);
    setMenu(null);
  };

  const runSession = (action: () => void) => {
    setMenu(null);
    action();
  };

  const badge = (id: Screen) =>
    id === "faltas" && alertCount > 0 ? (
      <span className="d-badge" aria-label={`${alertCount} em atenção`}>
        {alertCount}
      </span>
    ) : null;

  const sessionList = sessionItems.map((item, index) => (
    <Fragment key={item.label}>
      {item.danger && index > 0 ? <hr /> : null}
      <button
        type="button"
        role="menuitem"
        className={`d-it${item.danger ? " d-dg" : ""}`}
        disabled={busy !== null}
        onClick={() => runSession(item.action)}
      >
        <Ic name={item.icon} size={18} />
        {item.label}
      </button>
    </Fragment>
  ));

  return (
    <>
      <nav
        className="d-rail"
        aria-label="Principal"
        onTransitionEnd={placeIndicator}
      >
        <div className="d-brand">
          <BrandMark />
          <BrandWordmark />
        </div>
        <div className="d-nav" ref={navRef}>
          {NAV_GROUPS.map((group) => (
            <Fragment key={group.label}>
              <h3>{group.label}</h3>
              {group.items.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className="d-nav-i"
                  title={item.label}
                  aria-current={screen === item.id ? "page" : undefined}
                  onClick={() => go(item.id)}
                >
                  <Ic name={item.icon} />
                  <span className="d-lbl">{item.label}</span>
                  {badge(item.id)}
                </button>
              ))}
            </Fragment>
          ))}
        </div>
        <div className="d-rail-foot">
          <button
            type="button"
            className="d-nav-i d-rail-toggle"
            aria-label={collapsed ? "Expandir menu" : "Recolher menu"}
            title={collapsed ? "Expandir menu" : "Recolher menu"}
            onClick={onToggleCollapse}
          >
            <Ic name="back" />
            <span className="d-lbl">Recolher menu</span>
          </button>
          <button
            type="button"
            className="d-me"
            data-menu="profile"
            title="Conta"
            aria-haspopup="true"
            aria-expanded={menu === "profile"}
            onClick={() => setMenu(menu === "profile" ? null : "profile")}
          >
            <span className="d-avatar">{profileInitials}</span>
            <span className="d-meta">
              <b>{profileName}</b>
              <small>
                <i className="d-dot-live" />
                {profileStatus}
              </small>
            </span>
          </button>
        </div>
      </nav>

      <div className="d-topbar">
        <BrandMark />
        <BrandWordmark />
        <button
          type="button"
          className="d-topbar-me"
          aria-label={`Conta de ${profileName}`}
          aria-haspopup="dialog"
          onClick={() => setMenu("more")}
        >
          <span className="d-avatar">{profileInitials}</span>
        </button>
      </div>

      <nav
        className="d-tabbar"
        aria-label="Principal"
        style={{ "--tab-i": tabIndex } as CSSProperties}
        data-active={tabIndex >= 0}
      >
        {TAB_ITEMS.map((item) => (
          <button
            key={item.id}
            type="button"
            className="d-tab"
            aria-current={screen === item.id ? "page" : undefined}
            onClick={() => go(item.id)}
          >
            <Ic name={item.icon} size={22} />
            {item.label}
            {badge(item.id)}
          </button>
        ))}
        <button
          type="button"
          className="d-tab"
          data-menu="more"
          aria-haspopup="dialog"
          aria-current={
            MORE_ITEMS.some((item) => item.id === screen) ? "page" : undefined
          }
          onClick={() => setMenu("more")}
        >
          <Ic name="more" size={22} />
          Mais
        </button>
      </nav>

      {profilePop.mounted ? (
        <div
          className={`d-pop${profilePop.closing ? " d-closing" : ""}`}
          role="menu"
          aria-label="Conta"
        >
          <div className="d-pop-head">
            <span className="d-avatar">{profileInitials}</span>
            <div>
              <b>{profileName}</b>
              <div className="d-mut d-sm">{profileStatus}</div>
            </div>
          </div>
          <hr />
          <div className="d-sheet-theme">
            <div className="d-ph2">Tema</div>
            <ThemeToggle theme={theme} onChange={onThemeChange} size="md" />
          </div>
          <hr />
          {sessionList}
        </div>
      ) : null}

      {morePop.mounted ? (
        <div
          className={`d-scrim d-sheet${morePop.closing ? " d-closing" : ""}`}
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              setMenu(null);
            }
          }}
        >
          <div
            className="d-sheetbox"
            role="dialog"
            aria-modal="true"
            aria-label="Mais opções"
          >
            <div className="d-grab" />
            <div className="d-sheet-me">
              <span className="d-avatar">{profileInitials}</span>
              <div className="d-sheet-who">
                <b>{profileName}</b>
                <div className="d-mut d-sm">{profileStatus}</div>
              </div>
              <ThemeToggle theme={theme} onChange={onThemeChange} />
            </div>
            <div className="d-sheet-list">
              {MORE_ITEMS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className="d-sheet-row"
                  aria-current={screen === item.id ? "page" : undefined}
                  onClick={() => go(item.id)}
                >
                  <Ic name={item.icon} size={20} />
                  <span>{item.label}</span>
                  <Ic name="chev" size={16} />
                </button>
              ))}
            </div>
            <div className="d-sheet-acts">
              {sessionItems
                .filter((item) => !item.danger)
                .map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    className="d-sheet-act"
                    disabled={busy !== null}
                    onClick={() => runSession(item.action)}
                  >
                    <Ic name={item.icon} size={18} />
                    {item.label}
                  </button>
                ))}
            </div>
            {sessionItems
              .filter((item) => item.danger)
              .map((item) => (
                <button
                  key={item.label}
                  type="button"
                  className="d-sheet-danger"
                  disabled={busy !== null}
                  onClick={() => runSession(item.action)}
                >
                  {item.label}
                </button>
              ))}
          </div>
        </div>
      ) : null}
    </>
  );
}
