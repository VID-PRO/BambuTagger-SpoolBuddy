import { useEffect, useState } from 'react';
import { ExternalLink, Globe, Router, Save, Wifi, WifiOff } from 'lucide-react';
import { PageHeader, PageLoading } from '../components/PageHeader';
import { Badge, Button, Callout, Card, MetaRow, TextField } from '../components/ui';
import { useSpoolBuddy } from '../lib/store';

export function NetworkPage() {
  const k = useSpoolBuddy();
  const s = k.status;
  const [ssid, setSsid] = useState('');
  const [pass, setPass] = useState('');
  const [touched, setTouched] = useState(false);
  const [saving, setSaving] = useState(false);
  const [hostname, setHostname] = useState('');
  const [hostTouched, setHostTouched] = useState(false);
  const [hostSaving, setHostSaving] = useState(false);

  useEffect(() => {
    if (s?.meta.wifi_ssid) setSsid(s.meta.wifi_ssid);
  }, [s?.meta.wifi_ssid]);

  useEffect(() => {
    if (s?.meta.hostname) setHostname(s.meta.hostname);
  }, [s?.meta.hostname]);

  if (!s) return <PageLoading />;
  const m = s.meta;

  const ssidError = touched && !ssid.trim()
    ? 'Bitte den Namen deines WLANs angeben.'
    : touched && ssid.trim().length > 32
      ? 'Der WLAN-Name darf maximal 32 Zeichen lang sein.'
      : undefined;
  const passError = touched && pass.length > 64 ? 'Das WLAN-Passwort ist zu lang.' : undefined;
  const hostClean = hostname.trim().toLowerCase();
  const hostValid = Boolean(hostClean) && hostClean.length <= 31 && /^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/.test(hostClean);
  const hostError = hostTouched && !hostClean
    ? 'Bitte einen Hostnamen angeben.'
    : hostTouched && hostClean.length > 31
      ? 'Der Hostname darf maximal 31 Zeichen lang sein.'
      : hostTouched && !/^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/.test(hostClean)
        ? 'Nur Kleinbuchstaben, Ziffern und Bindestriche, nicht am Anfang oder Ende.'
        : undefined;

  const saveHost = async () => {
    setHostTouched(true);
    if (!hostValid) return;
    setHostSaving(true);
    try {
      const ok = await k.act('/api/actions/hostname', { hostname: hostClean }, 'Hostname gespeichert');
      if (ok) {
        setHostname(hostClean);
        setHostTouched(false);
      }
    } finally {
      setHostSaving(false);
    }
  };

  const save = async () => {
    setTouched(true);
    if (!ssid.trim() || ssid.trim().length > 32 || pass.length > 64) return;
    setSaving(true);
    try {
      const ok = await k.act('/api/actions/wifi', { ssid: ssid.trim(), password: pass }, 'WLAN-Daten gespeichert – Verbindung wird hergestellt');
      if (ok) setPass('');
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <PageHeader
        eyebrow="NETZWERK · WLAN & HOTSPOT"
        title={
          <>
            Verbunden. <span className="accent">Und immer erreichbar.</span>
          </>
        }
        lead="Das SpoolBuddy arbeitet im 2,4-GHz-WLAN. Ist das konfigurierte Netz nicht erreichbar, öffnet es automatisch seinen Hotspot samt Captive Portal."
      />

      <Card
        eyebrow="AKTUELLER STATUS"
        title={m.wifi_connected ? `${m.wifi_ssid || 'WLAN'} verbunden` : m.ap_active ? 'Hotspot-Modus aktiv' : 'Nicht verbunden'}
        action={
          m.wifi_connected ? (
            <Badge tone="accent" dot>WLAN verbunden</Badge>
          ) : m.ap_active ? (
            <Badge tone="warning" dot>Hotspot aktiv</Badge>
          ) : (
            <Badge tone="danger" dot>Offline</Badge>
          )
        }
      >
        <div className="meta-grid">
          <MetaRow label="WLAN" value={m.wifi_connected ? m.wifi_ssid || 'Verbunden' : '—'} />
          <MetaRow label="IP-Adresse" value={m.ip || '—'} mono />
          <MetaRow label="Signal" value={m.wifi_connected ? `${m.wifi_rssi} dBm` : '—'} />
          <MetaRow
            label="Hostname"
            value={
              m.wifi_connected && m.ip ? (
                <a className="inline-link" href={`http://${m.hostname}.local`} target="_blank" rel="noreferrer">
                  http://{m.hostname}.local <ExternalLink size={12} />
                </a>
              ) : (
                `${m.hostname}.local`
              )
            }
          />
          <MetaRow label="Hotspot" value={m.ap_active ? 'Aktiv' : 'Inaktiv'} />
          <MetaRow label="Hotspot-IP" value={m.ap_active ? m.ap_ip || '192.168.4.1' : '—'} mono />
          <MetaRow label="MAC-Adresse" value={m.mac} mono />
          <MetaRow label="Web-Build" value={m.web_build} mono />
        </div>
        {!m.wifi_connected && m.ap_active && (
          <Callout tone="info" title="So erreichst du das SpoolBuddy im Hotspot-Modus">
            Verbinde dein Gerät mit dem Hotspot-WLAN des SpoolBuddy und öffne <code>http://{m.ap_ip || '192.168.4.1'}</code> im Browser. Die Zugangsdaten des Hotspots stehen in der ESPHome-Konfiguration (<code>wifi: ap:</code>).
          </Callout>
        )}
      </Card>

      <Card
        eyebrow="HOSTNAME & MDNS"
        title="Netzwerkname"
        subtitle="Unter diesem Namen ist das SpoolBuddy im lokalen Netzwerk erreichbar. Wird in NVS gespeichert und bleibt bei OTA-Updates erhalten."
        action={<Badge tone="accent" dot>{m.hostname}.local</Badge>}
      >
        <div className="form-grid">
          <TextField
            label="Hostname"
            value={hostname}
            onChange={(e) => {
              setHostname(e.target.value);
              if (!hostTouched) setHostTouched(true);
            }}
            onBlur={() => setHostTouched(true)}
            error={hostError}
            placeholder="bambutagger-spoolbuddy"
            autoComplete="off"
            spellCheck={false}
            hint={`Erlaubt: Kleinbuchstaben, Ziffern und Bindestriche (1-31 Zeichen). Erreichbar unter http://${hostClean || m.hostname}.local`}
          />
        </div>
        <div className="hero-actions">
          <Button icon={<Save size={16} />} onClick={() => void saveHost()} loading={hostSaving} disabled={!hostValid || hostClean === m.hostname}>
            Hostname speichern
          </Button>
          <span className="muted small">mDNS und DHCP-Hostname werden sofort aktualisiert; der Router kann den neuen Namen ggf. erst nach dem n&auml;chsten Verbinden anzeigen.</span>
        </div>
      </Card>

      <Card
        eyebrow="WLAN WECHSELN"
        title="Heimnetzwerk"
        subtitle="Die Zugangsdaten werden im SpoolBuddy gespeichert; das Gerät verbindet sich anschließend neu."
      >
        <div className="form-grid">
          <TextField
            label="Netzwerkname (SSID)"
            value={ssid}
            onChange={(e) => setSsid(e.target.value)}
            error={ssidError}
            placeholder="Name deines WLANs"
            autoComplete="off"
            spellCheck={false}
            hint="Nur 2,4 GHz wird unterstützt."
          />
          <TextField
            label="WLAN-Passwort"
            type="password"
            value={pass}
            onChange={(e) => setPass(e.target.value)}
            error={passError}
            placeholder="Passwort eingeben"
            autoComplete="new-password"
            hint="Leer lassen für ein offenes WLAN – das bisherige Passwort wird sonst ersetzt."
          />
        </div>
        <div className="hero-actions">
          <Button icon={<Wifi size={16} />} onClick={() => void save()} loading={saving} disabled={!ssid.trim() || Boolean(ssidError) || Boolean(passError)}>
            Speichern &amp; verbinden
          </Button>
          <span className="muted small">Nach dem Speichern kann die Verbindung kurz unterbrochen sein; die Seite verbindet sich automatisch wieder.</span>
        </div>
        <div className="help-grid">
          <div className="help-item">
            <span className="help-icon"><Router size={16} /></span>
            <div>
              <strong>Hotspot-Fallback</strong>
              <span className="muted small">Kann das WLAN nicht erreicht werden, startet das SpoolBuddy seinen ESPHome-Fallback-Hotspot mit Captive Portal.</span>
            </div>
          </div>
          <div className="help-item">
            <span className="help-icon"><Globe size={16} /></span>
            <div>
              <strong>Hostname &amp; mDNS</strong>
              <span className="muted small">Der Netzwerkname (<code>{m.hostname}.local</code>) l&auml;sst sich hier und auf dem Display unter <strong>Settings &gt; WiFi</strong> &auml;ndern.</span>
            </div>
          </div>
          <div className="help-item">
            <span className="help-icon"><WifiOff size={16} /></span>
            <div>
              <strong>Ersteinrichtung</strong>
              <span className="muted small">Im Hotspot-Modus leitet das Captive Portal unbekannte Seiten auf die Einrichtungsseite um – diese Web-Oberfläche ist unter <code>http://{m.ap_ip || '192.168.4.1'}</code> erreichbar.</span>
            </div>
          </div>
        </div>
      </Card>
    </>
  );
}
