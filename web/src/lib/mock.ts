import type { Backend } from './backend';
import type {
  ActionResponse,
  AmsTray,
  AmsUnit,
  DeviceMeta,
  FilamentInfo,
  InventoryResponse,
  InventorySpool,
  JsonObject,
  PrinterInfo,
  StatusResponse,
  StorageLocation,
  TagFilamentInfo,
  WledSpoolSearchConfig,
  WledTestResult,
} from './types';

const sleep = (ms: number) => new Promise<void>((r) => window.setTimeout(r, ms));

const EMPTY_FILAMENT: FilamentInfo = {
  tray_uuid: '',
  material_type: '',
  color_hex: '',
  min_temp: 0,
  max_temp: 0,
  tag_type: '',
  tag_format: '',
  sak: 0,
  spool_name: '',
  spool_id: 0,
  brand: '',
  subtype: '',
  color_name: '',
  label_weight_g: 0,
  weight_used_g: 0,
  core_weight_g: 0,
  storage_location: '',
};

const EMPTY_TAG_FILAMENT: TagFilamentInfo = {
  valid: false,
  format: '',
  brand: '',
  material: '',
  detailed_type: '',
  subtype: '',
  variant_id: '',
  material_id: '',
  color_hex: '',
  color_name: '',
  spool_weight: 0,
  core_weight: 0,
  diameter: 0,
  nozzle_temp_min: 0,
  nozzle_temp_max: 0,
  bed_temp: 0,
  drying_temp: 0,
  drying_time: 0,
  version: 0,
  capacity: 0,
  cc_copy: false,
  slicer_name: '',
  rgba: '',
  effect_type: '',
  core_weight_catalog_id: 0,
};

const INVENTORY: InventorySpool[] = [
  {
    id: 12, material: 'PLA', subtype: 'Basic', brand: 'Bambu Lab', color_name: 'Jade White', color_hex: 'F2F2EE', rgba: 'F2F2EEFF',
    location: 'Billy-01 Row 1 Col 1', location_id: 1, net_weight_g: 1000, weight_used_g: 316, remaining_g: 684, core_weight_g: 210,
    last_scale_weight_g: 894, cost_per_kg: 19.99, nozzle_temp_min: 190, nozzle_temp_max: 230,
    tag_uid: 'A3F19C2B', slicer_filament: 'Bambu PLA Basic', tagged: true,
  },
  {
    id: 15, material: 'PETG', subtype: 'HF', brand: 'Bambu Lab', color_name: 'Schwarz', color_hex: '1B1C1E', rgba: '1B1C1EFF',
    location: 'Billy-01 Row 2 Col 3', location_id: 0, net_weight_g: 1000, weight_used_g: 588, remaining_g: 412, core_weight_g: 210,
    last_scale_weight_g: 622, cost_per_kg: 22.99, nozzle_temp_min: 230, nozzle_temp_max: 260,
    tag_uid: '7C42E8D1', slicer_filament: 'Bambu PETG HF', tagged: true,
  },
  {
    id: 18, material: 'PLA', subtype: 'Galaxy', brand: 'Bambu Lab', color_name: 'Sunset Orange', color_hex: 'E8632A', rgba: 'E8632AFF',
    location: 'Billy-01 Row 3 Col 2', location_id: 2, net_weight_g: 1000, weight_used_g: 110, remaining_g: 890, core_weight_g: 210,
    last_scale_weight_g: 1100, cost_per_kg: 24.99, nozzle_temp_min: 190, nozzle_temp_max: 230,
    tag_uid: '', slicer_filament: 'Bambu PLA Galaxy', tagged: false,
  },
  {
    id: 21, material: 'ABS', subtype: 'GF', brand: 'eSUN', color_name: 'Grau', color_hex: '7A7D82', rgba: '7A7D82FF',
    location: 'Trockenbox', location_id: 3, net_weight_g: 1000, weight_used_g: 250, remaining_g: 750, core_weight_g: 200,
    last_scale_weight_g: 950, cost_per_kg: 17.5, nozzle_temp_min: 240, nozzle_temp_max: 270,
    tag_uid: '', slicer_filament: '', tagged: false,
  },
];

export class MockBackend implements Backend {
  kind = 'demo' as const;
  baseUrl = '';
  private startedAt = Date.now();
  private statusMessage = 'Bereit';
  private backendState: StatusResponse['backend_state'] = 'registered';
  private weight = { grams: 742.5, stable: true, ok: true };
  private nfcPresent = true;
  private lastTagUid = '7C42E8D1';
  private spoolSelected = true;
  private currentSpoolId = 15;
  private tagState: StatusResponse['tag_state'] = 'matches';
  private tagWritable = true;
  private tagFilament: TagFilamentInfo = {
    ...EMPTY_TAG_FILAMENT,
    valid: true,
    format: 'open_tag_3d',
    brand: 'Bambu Lab',
    material: 'PETG',
    detailed_type: 'PETG HF',
    subtype: 'HF',
    color_hex: '1B1C1E',
    color_name: 'Schwarz',
    spool_weight: 1000,
    core_weight: 210,
    diameter: 1.75,
    nozzle_temp_min: 230,
    nozzle_temp_max: 260,
    bed_temp: 70,
    slicer_name: 'Bambu PETG HF',
  };
  private tagWrite: StatusResponse['tag_write'] = { stage: 'none', spool_id: 0, message: '', on_scale: false, erase: false, deadline_ms: 0 };
  private assignNote = '';
  private assignSlotDesc = '';
  private awaitingPlateClear = false;
  private proposeArchive = false;
  private createdSpoolId = 0;
  private locations: StorageLocation[] = [
    {
      id: 1,
      name: 'Row 1 Col 1',
      path: 'Billy-01 / Row 1 Col 1',
      identifier: 'LOC-TAG-01',
      spool_count: 1,
      wled_config: { url: 'http://192.168.1.50', segment: 0, first_led: 0, led_count: 2 },
    },
    { id: 2, name: 'Row 2 Col 3', path: 'Billy-01 / Row 2 Col 3', identifier: '', spool_count: 1, wled_config: null },
    {
      id: 3,
      name: 'Trockenbox',
      path: 'Trockenbox',
      identifier: '',
      spool_count: 1,
      wled_config: { url: 'http://192.168.1.50', segment: 1, first_led: 0, led_count: 2 },
    },
  ];
  private locationPending = 0;
  private locationConflict = '';
  private labelPrinter = {
    host: '0.0.0.0',
    media: 38,
    template: 'roll',
    roll_length_mm: 30,
    fields: 'brand,material,hex,name,location,qr,spool_id',
  };
  private plugs = [{ id: 1, name: 'Drucker-Steckdose', on: true }];
  private printers: PrinterInfo[] = [
    { id: 'p1', name: 'X1 Carbon', online: true, serial_number: '00M09A000000001', ip_address: '192.168.1.50', model: 'X1 Carbon' },
  ];
  private selectedPrinterId = 'p1';
  private backendUrl = 'http://192.168.1.100:8000';
  private wledConfig: WledSpoolSearchConfig = {
    enabled: true,
    brightness: 100,
    color: '#00E676',
    spool_color: false,
  };
  private wledConfigLoaded = true;
  private wledConfigLoading = false;
  private wledConfigSaving = false;
  private wledConfigError = '';
  private wledConfigGeneration = 1;
  private wledTest: WledTestResult = {
    running: false,
    done: false,
    ok: false,
    url: '',
    message: '',
    name: '',
    version: '',
    leds: 0,
    max_segments: 0,
    generation: 0,
  };
  private hostname = 'bambutagger-spoolbuddy';
  private apiKeySet = true;
  private printer = {
    connected: true,
    error: false,
    nozzle_temp: 219.4,
    nozzle_target: 220,
    bed_temp: 59.8,
    bed_target: 60,
    print_progress: 42.5,
    remaining_time_min: 87,
    layer_num: 128,
    total_layers: 301,
    print_state: 'RUNNING',
    print_stage: 'Druckt',
    print_job: 'Benchy_0.2mm_PLA',
    dual_nozzle: false,
    tray_now: 1,
  };
  private inventory: InventorySpool[] = JSON.parse(JSON.stringify(INVENTORY));
  private amsUnits: AmsUnit[] = [
    {
      id: 0, name: 'AMS', custom_name: '', display_name: 'AMS-A', temp: 31.4, humidity: 28, nozzle: -1,
      is_ht: false, is_vt: false, drying: false,
      trays: [
        this.tray(0, 'PLA', 'F2F2EE', 12),
        this.tray(1, 'PETG', '1B1C1E', 15),
        this.tray(2, '', '000000', 0),
        this.tray(3, 'PLA', 'E8632A', 18),
      ],
    },
    {
      id: 1, name: 'AMS HT', custom_name: '', display_name: 'AMS-B', temp: 0, humidity: 0, nozzle: -1,
      is_ht: true, is_vt: false, drying: false, trays: [],
    },
  ];
  static async create(): Promise<MockBackend> {
    await sleep(40);
    return new MockBackend();
  }

  private tray(slot: number, material: string, color: string, spoolId: number): AmsTray {
    const sp = this.inventory.find((x) => x.id === spoolId);
    return {
      slot,
      present: Boolean(sp),
      material_type: material,
      color_hex: color,
      nozzle_temp_min: sp?.nozzle_temp_min ?? 0,
      nozzle_temp_max: sp?.nozzle_temp_max ?? 0,
      spool_id: spoolId,
      label_weight_g: sp?.net_weight_g ?? 0,
      remaining_g: sp?.remaining_g ?? 0,
      remain_pct: sp ? Math.round((sp.remaining_g / Math.max(1, sp.net_weight_g)) * 100) : -1,
      brand: sp?.brand ?? '',
      subtype: sp?.subtype ?? '',
      color_name: sp?.color_name ?? '',
    };
  }

  private refreshTrays() {
    for (const unit of this.amsUnits) {
      unit.trays = unit.trays.map((t) => (t.spool_id > 0 ? this.tray(t.slot, t.material_type, t.color_hex, t.spool_id) : this.tray(t.slot, '', '000000', 0)));
    }
  }

  private currentFilament(): FilamentInfo {
    if (!this.spoolSelected || this.currentSpoolId <= 0) return { ...EMPTY_FILAMENT };
    const sp = this.inventory.find((x) => x.id === this.currentSpoolId);
    if (!sp) return { ...EMPTY_FILAMENT };
    return {
      tray_uuid: `TAG-${sp.tag_uid || sp.id}`,
      material_type: sp.material,
      color_hex: sp.color_hex,
      min_temp: sp.nozzle_temp_min,
      max_temp: sp.nozzle_temp_max,
      tag_type: 'ntag',
      tag_format: 'open_tag_3d',
      sak: 0,
      spool_name: `${sp.material} ${sp.subtype} · ${sp.color_name}`,
      spool_id: sp.id,
      brand: sp.brand,
      subtype: sp.subtype,
      color_name: sp.color_name,
      label_weight_g: sp.net_weight_g,
      weight_used_g: sp.weight_used_g,
      core_weight_g: sp.core_weight_g,
      storage_location: sp.location,
    };
  }

  private meta(): DeviceMeta {
    const uptime = Math.floor((Date.now() - this.startedAt) / 1000) + 5210;
    return {
      name: this.hostname,
      hostname: this.hostname,
      firmware: 'BambuTagger-3.0.1',
      project_version: '3.0.1',
      esphome_version: '2026.11.3',
      build: 'Demo-Simulation',
      chip: 'ESP32-S3 rev 0.2 (Demo)',
      mac: 'A4:CB:8F:D9:7F:D4',
      uptime_s: uptime,
      heap_free: 148320 - (uptime % 60) * 90,
      heap_total: 340000,
      psram_free: 6100000 - (uptime % 60) * 400,
      psram_total: 8388608,
      wifi_connected: true,
      ap_active: false,
      wifi_ssid: 'Demo-WLAN',
      wifi_rssi: -52,
      ip: '192.168.1.87',
      ap_ip: '',
      web_build: 'demo',
      has_scale: true,
      has_nfc: true,
      has_speaker: true,
    };
  }

  async getStatus(): Promise<StatusResponse> {
    await sleep(25);
    return {
      meta: this.meta(),
      backend_state: this.backendState,
      status_message: this.statusMessage,
      health: { backend: this.backendState === 'registered', printer: true, nfc: true, scale: true },
      weight: { ...this.weight, has_scale: true },
      nfc_state_present: this.nfcPresent,
      last_tag_uid: this.lastTagUid,
      spool_selected: this.spoolSelected,
      nfc_ok: true,
      scale_ok: this.weight.ok,
      current_filament: this.currentFilament(),
      tag_filament: { ...this.tagFilament },
      tag_state: this.tagState,
      tag_writable: this.tagWritable,
      tag_write: { ...this.tagWrite },
      spool_lookup: { spool_id: 0, state: 'idle', material: '', subtype: '', brand: '', color_name: '', color_hex: '' },
      nfc_scan_generation: 3,
      unlinked_tag_expiry_ms: 0,
      spool_assign_expiry_ms: 0,
      assign_success: false,
      assign_slot_desc: this.assignSlotDesc,
      assign_warn: '',
      assign_note: this.assignNote,
      assign_note_short: this.assignNote,
      assign_note_loading: false,
      awaiting_plate_clear: this.awaitingPlateClear,
      propose_archive: this.proposeArchive,
      selected_printer_idx: Math.max(0, this.printers.findIndex((p) => p.id === this.selectedPrinterId)),
      selected_printer_id: this.selectedPrinterId,
      printer_connected: this.printer.connected && Boolean(this.printers.find((p) => p.id === this.selectedPrinterId)),
      printer_error: false,
      printers: this.printers.map((p) => ({ ...p })),
      backend_url: this.backendUrl,
      backend_api_key_set: this.apiKeySet,
      wled_config: {
        loaded: this.wledConfigLoaded,
        loading: this.wledConfigLoading,
        saving: this.wledConfigSaving,
        error: this.wledConfigError,
        generation: this.wledConfigGeneration,
        config: { ...this.wledConfig },
      },
      wled_test: { ...this.wledTest },
      location_wled_saving: false,
      location_wled_error: '',
      location_wled_generation: 1,
      label_printer: {
        present: true,
        name: 'Brother QL-600 (Demo)',
        host_configurable: true,
        host: this.labelPrinter.host,
        media_configurable: true,
        media: this.labelPrinter.media,
        template: this.labelPrinter.template,
        roll_length_mm: this.labelPrinter.roll_length_mm,
        fields: this.labelPrinter.fields,
        busy: false,
      },
      timezone: 'Europe/Berlin',
      printer: { ...this.printer },
      ams_units: this.amsUnits.map((u) => ({ ...u, trays: u.trays.map((t) => ({ ...t })) })),
      storage_locations: this.locations.map((l) => ({
        ...l,
        wled_config: l.wled_config ? { ...l.wled_config } : null,
      })),
      storage_locations_loading: false,
      location_link_pending_id: this.locationPending,
      location_link_conflict_msg: this.locationConflict,
      plugs: this.plugs.map((p) => ({ ...p })),
      power_plug_id: this.plugs[0]?.id ?? 0,
      inventory_count: this.inventory.length,
      now_ms: Math.floor(Date.now() - this.startedAt),
    };
  }

  async getInventory(): Promise<InventoryResponse> {
    await sleep(20);
    const recent = [...this.inventory].sort((a, b) => b.id - a.id).slice(0, 9).map((s) => ({
      id: s.id,
      material: s.material,
      brand: s.brand,
      color_hex: s.color_hex,
    }));
    return {
      inventory_spools: this.inventory.map((s) => ({ ...s })),
      inventory_count: this.inventory.length,
      inventory_spools_loading: false,
      inventory_spools_generation: 1,
      recent_spools: recent,
      recent_spools_loading: false,
      recent_spools_generation: 1,
      created_spool_id: this.createdSpoolId,
    };
  }

  async action(path: string, payload: JsonObject = {}): Promise<ActionResponse> {
    await sleep(120);
    const str = (k: string) => String(payload[k] ?? '');
    const num = (k: string) => Number(payload[k] ?? 0);
    switch (path) {
      case '/api/actions/tare':
        this.weight = { grams: 0, stable: true, ok: true };
        this.statusMessage = 'Tarieren abgeschlossen';
        break;
      case '/api/actions/calibrate':
        this.weight = { grams: num('reference_weight_g'), stable: true, ok: true };
        this.statusMessage = 'Kalibrierung abgeschlossen';
        break;
      case '/api/actions/refresh':
        this.statusMessage = 'Daten werden aktualisiert';
        break;
      case '/api/actions/select-printer': {
        const id = str('printer_id');
        if (this.printers.some((p) => p.id === id)) {
          this.selectedPrinterId = id;
          this.statusMessage = 'Drucker ausgewählt';
        }
        break;
      }
      case '/api/actions/backend-config': {
        const url = str('backend_url').trim();
        if (!/^https?:\/\//i.test(url)) {
          return { ok: false, error: 'Die Bambuddy-URL muss mit http:// oder https:// beginnen.' };
        }
        this.backendUrl = url.replace(/\/+$/, '');
        if (str('api_key').trim()) this.apiKeySet = true;
        this.backendState = 'registered';
        this.statusMessage = 'Bambuddy-Verbindung gespeichert';
        break;
      }
      case '/api/actions/dismiss-spool':
        this.spoolSelected = false;
        this.currentSpoolId = 0;
        this.nfcPresent = false;
        this.lastTagUid = '';
        this.tagFilament = { ...EMPTY_TAG_FILAMENT };
        this.tagState = 'none';
        this.statusMessage = 'Spule geschlossen';
        break;
      case '/api/actions/create-from-tag': {
        const tf = this.tagFilament;
        if (!tf.valid) return { ok: false, error: 'Kein auswertbarer Tag-Payload vorhanden' };
        const id = Math.max(...this.inventory.map((s) => s.id), 0) + 1;
        const tfHex = (tf.color_hex || '888888').replace(/^#/, '');
        const sp: InventorySpool = {
          id, material: tf.material || 'PLA', subtype: tf.subtype, brand: tf.brand, color_name: tf.color_name || tf.color_hex,
          color_hex: tfHex, rgba: tf.rgba || `${tfHex.slice(0, 6)}FF`, location: '', location_id: 0, net_weight_g: tf.spool_weight || 1000,
          weight_used_g: 0, remaining_g: tf.spool_weight || 1000, core_weight_g: tf.core_weight, last_scale_weight_g: 0,
          cost_per_kg: 0, nozzle_temp_min: tf.nozzle_temp_min, nozzle_temp_max: tf.nozzle_temp_max,
          tag_uid: this.lastTagUid, slicer_filament: tf.slicer_name, tagged: true,
        };
        this.inventory.push(sp);
        this.createdSpoolId = id;
        this.currentSpoolId = id;
        this.spoolSelected = true;
        this.statusMessage = `Spule #${id} angelegt`;
        break;
      }
      case '/api/actions/link-tag': {
        const id = num('spool_id');
        const sp = this.inventory.find((s) => s.id === id);
        if (!sp) return { ok: false, error: 'Spule nicht gefunden' };
        sp.tag_uid = this.lastTagUid;
        sp.tagged = true;
        this.currentSpoolId = id;
        this.spoolSelected = true;
        this.statusMessage = `Tag mit Spule #${id} verknüpft`;
        break;
      }
      case '/api/actions/unlink-tag': {
        const sp = this.inventory.find((s) => s.id === this.currentSpoolId);
        if (sp) {
          sp.tag_uid = '';
          sp.tagged = false;
        }
        this.spoolSelected = false;
        this.currentSpoolId = 0;
        this.tagState = 'none';
        if (Boolean(payload.erase)) {
          this.tagFilament = { ...EMPTY_TAG_FILAMENT };
          this.nfcPresent = false;
          this.lastTagUid = '';
        }
        this.statusMessage = 'Tag entfernt';
        break;
      }
      case '/api/actions/tag-write':
        this.tagWrite = {
          stage: 'waiting',
          spool_id: num('spool_id') || this.currentSpoolId,
          message: '',
          on_scale: false,
          erase: false,
          deadline_ms: Math.floor(Date.now() - this.startedAt) + 60000,
        };
        this.statusMessage = 'Tag beschreiben – bitte Tag auflegen';
        window.setTimeout(() => {
          if (this.tagWrite.stage === 'waiting' || this.tagWrite.stage === 'writing') {
            this.tagWrite = { ...this.tagWrite, stage: 'done' };
            this.statusMessage = 'Tag geschrieben';
            const sp = this.inventory.find((s) => s.id === this.tagWrite.spool_id);
            if (sp) {
              sp.tag_uid = this.lastTagUid || sp.tag_uid || 'NEW-TAG';
              sp.tagged = true;
            }
          }
        }, 1400);
        break;
      case '/api/actions/tag-write-cancel':
        this.tagWrite = { ...this.tagWrite, stage: 'failed', message: 'Cancelled on the console' };
        this.statusMessage = 'Tag-Schreiben abgebrochen';
        break;
      case '/api/actions/tag-write-dismiss':
        this.tagWrite = { stage: 'none', spool_id: 0, message: '', on_scale: false, erase: false, deadline_ms: 0 };
        break;
      case '/api/actions/create-spool': {
        const id = Math.max(...this.inventory.map((s) => s.id), 0) + 1;
        const newHex = str('color_hex').replace(/^#/, '') || '888888';
        this.inventory.push({
          id,
          material: str('material').toUpperCase() || 'PLA',
          subtype: str('subtype'),
          brand: str('brand'),
          color_name: str('color_name'),
          color_hex: newHex,
          rgba: `${newHex.slice(0, 6)}FF`,
          location: '', location_id: 0,
          net_weight_g: num('label_weight') || 1000,
          weight_used_g: 0,
          remaining_g: num('label_weight') || 1000,
          core_weight_g: 0, last_scale_weight_g: 0, cost_per_kg: 0,
          nozzle_temp_min: 0, nozzle_temp_max: 0, tag_uid: '', slicer_filament: '', tagged: false,
        });
        this.createdSpoolId = id;
        this.statusMessage = `Spule #${id} angelegt`;
        break;
      }
      case '/api/actions/assign-slot': {
        const sp = this.inventory.find((s) => s.id === num('spool_id'));
        const unit = this.amsUnits.find((u) => u.id === num('ams_id'));
        if (!sp || !unit) return { ok: false, error: 'Spule oder AMS-Slot nicht gefunden' };
        const tray = unit.trays.find((t) => t.slot === num('tray_slot'));
        if (tray) {
          tray.spool_id = sp.id;
          tray.present = true;
          tray.material_type = sp.material;
          tray.color_hex = sp.color_hex;
          tray.remain_pct = Math.round((sp.remaining_g / Math.max(1, sp.net_weight_g)) * 100);
          tray.label_weight_g = sp.net_weight_g;
          tray.remaining_g = sp.remaining_g;
        }
        this.statusMessage = `Spule #${sp.id} ${unit.display_name} · Slot ${num('tray_slot') + 1} zugewiesen`;
        break;
      }
      case '/api/actions/clear-slot': {
        const unit = this.amsUnits.find((u) => u.id === num('ams_id'));
        const tray = unit?.trays.find((t) => t.slot === num('tray_slot'));
        if (tray) Object.assign(tray, this.tray(tray.slot, '', '000000', 0));
        this.statusMessage = 'Slot-Zuweisung entfernt';
        break;
      }
      case '/api/actions/record-weight': {
        const sp = this.inventory.find((s) => s.id === num('spool_id'));
        if (!sp) return { ok: false, error: 'Spule nicht gefunden' };
        const total = num('grams') || this.weight.grams;
        const remaining = Math.max(0, Math.min(sp.net_weight_g, total - sp.core_weight_g));
        sp.remaining_g = Math.round(remaining);
        sp.weight_used_g = Math.round((sp.net_weight_g - remaining) * 10) / 10;
        sp.last_scale_weight_g = total;
        this.refreshTrays();
        this.statusMessage = `Gewicht für Spule #${sp.id} gespeichert`;
        break;
      }
      case '/api/actions/archive-spool': {
        const id = num('spool_id');
        this.inventory = this.inventory.filter((s) => s.id !== id);
        this.proposeArchive = false;
        this.refreshTrays();
        this.statusMessage = `Spule #${id} archiviert`;
        break;
      }
      case '/api/actions/dismiss-archive':
        this.proposeArchive = false;
        this.statusMessage = 'Archivieren abgelehnt';
        break;
      case '/api/actions/untag-spool': {
        const sp = this.inventory.find((s) => s.id === num('spool_id'));
        if (sp) {
          sp.tag_uid = '';
          sp.tagged = false;
        }
        this.statusMessage = 'Tag-Verknüpfung entfernt';
        break;
      }
      case '/api/actions/toggle-plug': {
        const p = this.plugs.find((x) => x.id === num('plug_id'));
        if (p) p.on = !p.on;
        break;
      }
      case '/api/actions/begin-link-location':
        this.locationPending = num('location_id');
        this.locationConflict = '';
        this.statusMessage = 'NFC-Tag für Lagerort auflegen';
        break;
      case '/api/actions/cancel-link-location':
        this.locationPending = 0;
        this.statusMessage = 'Verknüpfen abgebrochen';
        break;
      case '/api/actions/unlink-location': {
        const loc = this.locations.find((l) => l.id === num('location_id'));
        if (loc) loc.identifier = '';
        this.statusMessage = 'Lagerort-Tag entfernt';
        break;
      }
      case '/api/actions/confirm-plate-clear':
        this.awaitingPlateClear = false;
        this.statusMessage = 'Bauplatte bestätigt';
        break;
      case '/api/actions/dismiss-plate-clear':
        this.awaitingPlateClear = false;
        break;
      case '/api/actions/wled-search': {
        this.statusMessage = 'WLED-Spulensuche aktualisiert';
        break;
      }
      case '/api/actions/locations-load':
        this.statusMessage = 'Lagerorte geladen';
        break;
      case '/api/actions/location-wled': {
        const loc = this.locations.find((l) => l.id === num('location_id'));
        if (!loc) return { ok: false, error: 'Lagerort nicht gefunden.' };
        const wc = payload.wled_config as Record<string, unknown> | null | undefined;
        if (!wc) {
          loc.wled_config = null;
        } else {
          const url = String(wc.url ?? '').trim().replace(/\/+$/, '');
          if (!/^https?:\/\//i.test(url)) return { ok: false, error: 'WLED-URL muss mit http:// oder https:// beginnen.' };
          const segment = Number(wc.segment ?? 0);
          const firstLed = Number(wc.first_led ?? 0);
          const ledCount = Number(wc.led_count ?? 0);
          if (!Number.isInteger(segment) || segment < 0 || segment > 31) {
            return { ok: false, error: 'Segment muss zwischen 0 und 31 liegen.' };
          }
          if (!Number.isInteger(firstLed) || firstLed < 0 || firstLed > 1199 ||
              !Number.isInteger(ledCount) || ledCount < 1 || ledCount > 1200 || firstLed + ledCount > 1200) {
            return { ok: false, error: 'LED-Bereich ungültig (erster LED 0-1199, Anzahl 1-1200, Summe max. 1200).' };
          }
          loc.wled_config = { url, segment, first_led: firstLed, led_count: ledCount };
        }
        this.statusMessage = 'WLED-Einstellungen des Lagerorts gespeichert';
        break;
      }
      case '/api/actions/wled-config-load': {
        this.wledConfigLoading = false;
        this.wledConfigLoaded = true;
        this.wledConfigError = '';
        this.wledConfigGeneration++;
        this.statusMessage = 'WLED-Konfiguration geladen';
        break;
      }
      case '/api/actions/wled-config': {
        const raw = payload as Record<string, unknown>;
        const cfg: WledSpoolSearchConfig = {
          enabled: Boolean(raw.enabled),
          brightness: Number(raw.brightness ?? 100),
          color: String(raw.color ?? '#00E676').toUpperCase(),
          spool_color: Boolean(raw.spool_color),
        };
        if (!Number.isInteger(cfg.brightness) || cfg.brightness < 0 || cfg.brightness > 100) {
          return { ok: false, error: 'Helligkeit muss zwischen 0 und 100 % liegen.' };
        }
        if (!/^#[0-9a-fA-F]{6}$/.test(cfg.color)) return { ok: false, error: 'Markierungsfarbe muss das Format #RRGGBB haben.' };
        this.wledConfig = cfg;
        this.wledConfigLoaded = true;
        this.wledConfigSaving = false;
        this.wledConfigError = '';
        this.wledConfigGeneration++;
        this.statusMessage = 'WLED-Konfiguration gespeichert';
        break;
      }
      case '/api/actions/print-label': {
        const spoolId = num('spool_id');
        if (!this.inventory.some((sp) => sp.id === spoolId)) {
          return { ok: false, error: 'Spule nicht gefunden.' };
        }
        this.statusMessage = `Etikettendruck für Spule #${spoolId} gestartet`;
        break;
      }
      case '/api/actions/label-printer-config': {
        const raw = payload as Record<string, unknown>;
        if (!raw.host && raw.media === undefined && raw.template === undefined) {
          return { ok: false, error: 'Keine Labelprinter-Einstellungen angegeben.' };
        }
        if (raw.host !== undefined) {
          const host = String(raw.host).trim();
          if (!host || host.length > 127 || !/^[a-zA-Z0-9._-]+$/.test(host)) {
            return { ok: false, error: 'Ungültige IP-Adresse oder Hostname.' };
          }
          this.labelPrinter.host = host;
        }
        if (raw.media !== undefined) {
          const media = Number(raw.media);
          if (![12, 29, 38, 50, 54, 62].includes(media)) {
            return { ok: false, error: 'Nicht unterstützte Bandbreite (12, 29, 38, 50, 54, 62 mm).' };
          }
          this.labelPrinter.media = media;
        }
        if (raw.template !== undefined) {
          const template = String(raw.template);
          if (!['roll', 'ams_holder_74x33', 'ams_holder_75x55', 'box_40x30', 'box_62x29', 'dymo_11352', 'dymo_99012'].includes(template)) {
            return { ok: false, error: 'Nicht unterstützte Vorlage.' };
          }
          this.labelPrinter.template = template;
        }
        if (raw.roll_length !== undefined) {
          const length = Number(raw.roll_length);
          if (!Number.isInteger(length) || length < 20 || length > 200) {
            return { ok: false, error: 'Etikettenlänge muss zwischen 20 und 200 mm liegen.' };
          }
          this.labelPrinter.roll_length_mm = length;
        }
        if (raw.fields !== undefined) {
          const fields = Array.isArray(raw.fields) ? raw.fields.join(',') : String(raw.fields ?? '');
          const allowed = ['brand', 'material', 'hex', 'name', 'location', 'material_number', 'temps', 'weight', 'note', 'added', 'qr', 'spool_id'];
          const list = fields.split(',').map((f) => f.trim()).filter(Boolean);
          if (list.some((f) => !allowed.includes(f)) || new Set(list).size !== list.length) {
            return { ok: false, error: 'Ungültige Etikettfelder.' };
          }
          this.labelPrinter.fields = allowed.filter((f) => list.includes(f)).join(',');
        }
        this.statusMessage = 'Labelprinter-Einstellungen gespeichert';
        break;
      }
      case '/api/actions/wled-test-connection': {
        const url = str('url').trim();
        if (!/^https?:\/\//i.test(url)) return { ok: false, error: 'WLED-URL muss mit http:// oder https:// beginnen.' };
        this.wledTest = {
          running: false,
          done: true,
          ok: true,
          url,
          message: '',
          name: 'WLED Demo',
          version: '0.15.0',
          leds: 40,
          max_segments: 16,
          generation: this.wledTest.generation + 1,
        };
        this.statusMessage = 'WLED-Verbindung erfolgreich';
        break;
      }
      case '/api/actions/timezone':
        break;
      case '/api/actions/hostname': {
        const host = str('hostname').trim().toLowerCase();
        if (!host || host.length > 31 || !/^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/.test(host)) {
          return { ok: false, error: 'Ungueltiger Hostname.' };
        }
        this.hostname = host;
        this.statusMessage = 'Hostname gespeichert';
        break;
      }
      case '/api/actions/wifi':
        this.statusMessage = 'WLAN gespeichert – Verbindung wird hergestellt';
        break;
      case '/api/actions/reboot':
      case '/api/system/reboot':
        this.startedAt = Date.now();
        break;
      default:
        return { ok: false, error: 'Unbekannte Aktion' };
    }
    return { ok: true, message: this.statusMessage };
  }
}
