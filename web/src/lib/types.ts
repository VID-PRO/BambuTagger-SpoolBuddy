export interface DeviceMeta {
  name: string;
  hostname: string;
  firmware: string;
  project_version: string;
  esphome_version: string;
  build: string;
  chip: string;
  mac: string;
  uptime_s: number;
  heap_free: number;
  heap_total: number;
  psram_free: number;
  psram_total: number;
  wifi_connected: boolean;
  ap_active: boolean;
  wifi_ssid: string;
  wifi_rssi: number;
  ip: string;
  ap_ip: string;
  web_build: string;
  has_scale: boolean;
  has_nfc: boolean;
  has_speaker: boolean;
}

export interface HealthInfo {
  backend: boolean;
  printer: boolean;
  nfc: boolean;
  scale: boolean;
}

export interface WeightInfo {
  grams: number;
  stable: boolean;
  ok: boolean;
  has_scale: boolean;
}

export interface FilamentInfo {
  tray_uuid: string;
  material_type: string;
  color_hex: string;
  min_temp: number;
  max_temp: number;
  tag_type: string;
  tag_format: string;
  sak: number;
  spool_name: string;
  spool_id: number;
  brand: string;
  subtype: string;
  color_name: string;
  label_weight_g: number;
  weight_used_g: number;
  core_weight_g: number;
  storage_location: string;
}

export interface TagFilamentInfo {
  valid: boolean;
  format: string;
  brand: string;
  material: string;
  detailed_type: string;
  subtype: string;
  variant_id: string;
  material_id: string;
  color_hex: string;
  color_name: string;
  spool_weight: number;
  core_weight: number;
  diameter: number;
  nozzle_temp_min: number;
  nozzle_temp_max: number;
  bed_temp: number;
  drying_temp: number;
  drying_time: number;
  version: number;
  capacity: number;
  cc_copy: boolean;
  slicer_name: string;
  rgba: string;
  effect_type: string;
  core_weight_catalog_id: number;
}

export interface TagWriteInfo {
  stage: 'none' | 'requesting' | 'waiting' | 'writing' | 'done' | 'failed';
  spool_id: number;
  message: string;
  on_scale: boolean;
  erase: boolean;
  deadline_ms: number;
}

export interface SpoolLookup {
  spool_id: number;
  state: 'idle' | 'loading' | 'found' | 'not_found' | 'failed';
  material: string;
  subtype: string;
  brand: string;
  color_name: string;
  color_hex: string;
}

export interface AmsTray {
  slot: number;
  present: boolean;
  material_type: string;
  color_hex: string;
  nozzle_temp_min: number;
  nozzle_temp_max: number;
  spool_id: number;
  label_weight_g: number;
  remaining_g: number;
  remain_pct: number;
  brand: string;
  subtype: string;
  color_name: string;
}

export interface AmsUnit {
  id: number;
  name: string;
  custom_name: string;
  display_name: string;
  temp: number;
  humidity: number;
  nozzle: number;
  is_ht: boolean;
  is_vt: boolean;
  drying: boolean;
  trays: AmsTray[];
}

export interface PrinterInfo {
  id: string;
  name: string;
  online: boolean;
  serial_number?: string;
  ip_address?: string;
  model?: string;
}

export interface PrinterTelemetry {
  connected: boolean;
  nozzle_temp: number;
  nozzle_target: number;
  bed_temp: number;
  bed_target: number;
  print_progress: number;
  remaining_time_min: number;
  layer_num: number;
  total_layers: number;
  print_state: string;
  print_stage: string;
  print_job: string;
  dual_nozzle: boolean;
  tray_now: number;
}

export interface StorageLocation {
  id: number;
  name: string;
  identifier: string;
  spool_count: number;
}

export interface SmartPlug {
  id: number;
  name: string;
  on: boolean;
}

export interface InventorySpool {
  id: number;
  material: string;
  subtype: string;
  brand: string;
  color_name: string;
  color_hex: string;
  location: string;
  location_id: number;
  net_weight_g: number;
  weight_used_g: number;
  remaining_g: number;
  core_weight_g: number;
  last_scale_weight_g: number;
  cost_per_kg: number;
  nozzle_temp_min: number;
  nozzle_temp_max: number;
  tag_uid: string;
  slicer_filament: string;
  tagged: boolean;
}

export interface RecentSpool {
  id: number;
  material: string;
  brand: string;
  color_hex: string;
}

export interface LocationShelfConfig {
  name: string;
  pin: number;
  enabled: boolean;
  rows: number;
  cols: number;
  pixelsPerSpool: number;
}

export interface LocationTargetConfig {
  url: string;
  loaded: boolean;
  allowedPins: number[];
  shelves: LocationShelfConfig[];
}

export interface LocationLedConfig {
  brightness: number;
  highlightColor: string;
  pulse: boolean;
  spoolColor: boolean;
}

export interface LocationsConfig {
  locationFormat: string;
  led: LocationLedConfig;
  saved: boolean;
  targets: LocationTargetConfig[];
}

export interface LocationSyncResult {
  url: string;
  ok: boolean;
  message: string;
}

export interface LocationsSyncStatus {
  running: boolean;
  mode: '' | 'pull' | 'push';
  done: number;
  total: number;
  results: LocationSyncResult[];
}

export interface BuddySearchDiscoveryResult {
  host: string;
  hostname: string;
  ip: string;
  version: string;
  chip: string;
  mac: string;
}

export interface BuddySearchDiscoveryStatus {
  running: boolean;
  done: boolean;
  generation: number;
  message: string;
  results: BuddySearchDiscoveryResult[];
}

export interface StatusResponse {
  meta: DeviceMeta;
  backend_state: 'disconnected' | 'connecting' | 'registered' | 'error';
  status_message: string;
  health: HealthInfo;
  weight: WeightInfo;
  nfc_state_present: boolean;
  last_tag_uid: string;
  spool_selected: boolean;
  nfc_ok: boolean;
  scale_ok: boolean;
  current_filament: FilamentInfo;
  tag_filament: TagFilamentInfo;
  tag_state: 'none' | 'matches' | 'differs' | 'needs_rewrite' | 'older_format';
  tag_writable: boolean;
  tag_write: TagWriteInfo;
  spool_lookup: SpoolLookup;
  nfc_scan_generation: number;
  unlinked_tag_expiry_ms: number;
  spool_assign_expiry_ms: number;
  assign_success: boolean;
  assign_slot_desc: string;
  assign_warn: string;
  assign_note: string;
  assign_note_short: string;
  assign_note_loading: boolean;
  awaiting_plate_clear: boolean;
  propose_archive: boolean;
  selected_printer_idx: number;
  selected_printer_id: string;
  printer_connected: boolean;
  printers: PrinterInfo[];
  backend_url: string;
  backend_api_key_set: boolean;
  buddysearch_url: string;
  buddysearch_urls: string[];
  buddysearch_discovery: BuddySearchDiscoveryStatus;
  timezone: string;
  locations_config: LocationsConfig;
  locations_sync: LocationsSyncStatus;
  printer: PrinterTelemetry;
  ams_units: AmsUnit[];
  storage_locations: StorageLocation[];
  storage_locations_loading: boolean;
  location_link_pending_id: number;
  location_link_conflict_msg: string;
  plugs: SmartPlug[];
  power_plug_id: number;
  inventory_count: number;
  now_ms: number;
}

export interface InventoryResponse {
  inventory_spools: InventorySpool[];
  inventory_count: number;
  inventory_spools_loading: boolean;
  inventory_spools_generation: number;
  recent_spools: RecentSpool[];
  recent_spools_loading: boolean;
  recent_spools_generation: number;
  created_spool_id: number;
}

export interface ActionResponse {
  ok: boolean;
  error?: string;
  message?: string;
}

export type JsonObject = Record<string, unknown>;
