"""Label printer core: prints a spool's label on a nearby label printer.

Bambuddy draws the label (POST /inventory/labels as a PNG at the printer's
resolution); this component turns the PNG into a 1-bit raster and hands it to
a driver (the printer's protocol: label_printer_phomemo) over a transport
(how the bytes travel: label_printer_ble). The UI talks only to this component. See
espoolbuddy/label_printer_m220.yaml for a package that wires the three together.
"""

import esphome.codegen as cg
import esphome.config_validation as cv
from esphome.const import CONF_ID

CODEOWNERS = ["@CSchlipp"]

label_printer_ns = cg.esphome_ns.namespace("label_printer")
LabelPrinter = label_printer_ns.class_("LabelPrinter", cg.Component)
LabelDriver = label_printer_ns.class_("LabelDriver")
LabelTransport = label_printer_ns.class_("LabelTransport")

bambuddy_api_ns = cg.esphome_ns.namespace("bambuddy_api")
BambuddyAPIComponent = bambuddy_api_ns.class_("BambuddyAPIComponent", cg.Component)

CONF_API_ID = "api_id"
CONF_DRIVER_ID = "driver_id"
CONF_TRANSPORT_ID = "transport_id"
CONF_PRINTERS = "printers"
CONF_NAME = "name"
CONF_LABEL_TEMPLATE = "label_template"
CONF_ROLL_LENGTH = "roll_length"
CONF_X_OFFSET = "x_offset"
CONF_LABEL_FIELDS = "label_fields"

# Bambuddy's single-label templates (the label-printer capable ones; sheet
# templates cannot be printed on a single-label head). Width runs across the
# head, length along the feed. A label a little wider than the printable area
# is shrunk to fit when it arrives; one far too wide is refused.
LABEL_TEMPLATES = [
    "roll",
    "ams_holder_74x33",
    "ams_holder_75x55",
    "box_40x30",
    "box_62x29",
    "dymo_11352",
    "dymo_99012",
]

# Bambuddy's label lines (LabelField in its label_renderer.py), top to bottom.
LABEL_FIELDS = [
    "brand",
    "material",
    "hex",
    "name",
    "location",
    "material_number",
    "temps",
    "weight",
    "note",
    "added",
    "qr",
    "spool_id",
]


def label_fields(value):
    """A list, or a comma-separated string (so it fits in a substitution)."""
    if isinstance(value, str):
        value = [v for v in (p.strip() for p in value.split(",")) if v]
    value = cv.ensure_list(cv.one_of(*LABEL_FIELDS, lower=True))(value)
    if len(set(value)) != len(value):
        raise cv.Invalid("label_fields lists a field twice")
    return value


# Against a wall: beyond any head, clamped to the row's edge when printed, so
# it works for every head and label width.
X_OFFSET_MAX = 2048
X_OFFSET_WALLS = {"center": 0, "right": X_OFFSET_MAX, "left": -X_OFFSET_MAX}


def x_offset(value):
    if isinstance(value, str) and value.strip().lower() in X_OFFSET_WALLS:
        return X_OFFSET_WALLS[value.strip().lower()]
    return cv.int_range(min=-X_OFFSET_MAX, max=X_OFFSET_MAX)(cv.int_(value))


# A selectable printer: a board-specific driver and the transport it talks
# over. A config can list several of these so the console offers a printer
# picker in Settings (saved in flash); the single driver_id/transport_id form
# stays the default for one-printer packages.
PRINTER_SCHEMA = cv.Schema(
    {
        cv.Optional(CONF_NAME, default=""): cv.string,
        cv.Required(CONF_DRIVER_ID): cv.use_id(LabelDriver),
        cv.Required(CONF_TRANSPORT_ID): cv.use_id(LabelTransport),
    }
)


def _validate_printers(config):
    single = CONF_DRIVER_ID in config or CONF_TRANSPORT_ID in config
    listed = bool(config.get(CONF_PRINTERS))
    if single and (CONF_DRIVER_ID not in config or CONF_TRANSPORT_ID not in config):
        raise cv.Invalid("driver_id and transport_id belong together")
    if not single and not listed:
        raise cv.Invalid("set driver_id/transport_id or a printers list")
    if single and listed:
        raise cv.Invalid("use either driver_id/transport_id or printers, not both")
    return config


CONFIG_SCHEMA = cv.All(
    cv.Schema(
        {
            cv.GenerateID(): cv.declare_id(LabelPrinter),
            cv.Required(CONF_API_ID): cv.use_id(BambuddyAPIComponent),
            cv.Optional(CONF_DRIVER_ID): cv.use_id(LabelDriver),
            cv.Optional(CONF_TRANSPORT_ID): cv.use_id(LabelTransport),
            cv.Optional(CONF_PRINTERS): cv.ensure_list(PRINTER_SCHEMA),
            cv.Optional(CONF_LABEL_TEMPLATE, default="roll"): cv.one_of(
                *LABEL_TEMPLATES, lower=True
            ),
            # Label length along the tape for template roll (Bambuddy allows
            # 20-200 mm, default 30 mm).
            cv.Optional(CONF_ROLL_LENGTH, default=30): cv.int_range(min=20, max=200),
            # Where the roll runs under the head: "right", "left" or "center", or
            # dots right of centre, negative for left. The M220's holder keeps a
            # roll narrower than the head against its right wall, so that's the
            # default.
            cv.Optional(CONF_X_OFFSET, default="right"): x_offset,
            # The lines to print; empty (the default) is whatever Bambuddy
            # prints by default.
            cv.Optional(CONF_LABEL_FIELDS, default=[]): label_fields,
        }
    ).extend(cv.COMPONENT_SCHEMA),
    _validate_printers,
)


async def to_code(config):
    var = cg.new_Pvariable(config[CONF_ID])
    await cg.register_component(var, config)
    cg.add(var.set_api(await cg.get_variable(config[CONF_API_ID])))
    if config.get(CONF_PRINTERS):
        for printer in config[CONF_PRINTERS]:
            driver = await cg.get_variable(printer[CONF_DRIVER_ID])
            transport = await cg.get_variable(printer[CONF_TRANSPORT_ID])
            cg.add(var.add_printer(printer[CONF_NAME], driver, transport))
    else:
        cg.add(var.set_driver(await cg.get_variable(config[CONF_DRIVER_ID])))
        cg.add(var.set_transport(await cg.get_variable(config[CONF_TRANSPORT_ID])))
    cg.add(var.set_label_template(config[CONF_LABEL_TEMPLATE]))
    cg.add(var.set_roll_length(config[CONF_ROLL_LENGTH]))
    cg.add(var.set_x_offset(config[CONF_X_OFFSET]))
    cg.add(var.set_label_fields(",".join(config[CONF_LABEL_FIELDS])))
    cg.add_define("USE_LABEL_PRINTER")
    # Same library name runtime_image's PNG decoder uses (the Printer page
    # cover image's online_image pulls it in): ESPHome's library reconciler
    # rejects two names for the same lib, so list the canonical one here too.
    cg.add_library("kikuchan98/pngle", "1.1.0")
