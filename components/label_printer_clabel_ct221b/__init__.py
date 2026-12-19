"""Clabel CT221B label printer protocol (a label_printer driver).

The CT221B is a 203 dpi thermal label printer for 40x30 mm stock. It speaks
TSPL over the vendor's Bluetooth LE transparent-UART service (the same
protocol the vendor app uses over Bluetooth SPP on Android). Pair it with a
transport (label_printer_ble) in a label_printer. See
espoolbuddy/label_printer_ct221b.yaml.
"""

import esphome.codegen as cg
import esphome.config_validation as cv
from esphome.const import CONF_ID, CONF_MODEL

from esphome.components.label_printer import LabelDriver

CODEOWNERS = ["@CSchlipp"]
DEPENDENCIES = ["label_printer"]

label_printer_clabel_ct221b_ns = cg.esphome_ns.namespace("label_printer_clabel_ct221b")
Ct221bDriver = label_printer_clabel_ct221b_ns.class_("Ct221bDriver", LabelDriver)
Model = Ct221bDriver.enum("Model")

MODELS = {"ct221b": Model.CT221B}

CONF_INVERT_BITMAP = "invert_bitmap"

CONFIG_SCHEMA = cv.Schema(
    {
        cv.GenerateID(): cv.declare_id(Ct221bDriver),
        cv.Optional(CONF_MODEL, default="ct221b"): cv.enum(MODELS, lower=True),
        # TSPL's BITMAP uses 0 = black, 1 = white; the core raster is 1 = black,
        # so the bytes are inverted by default. Set false if a printer's BLE
        # firmware expects 1 = black.
        cv.Optional(CONF_INVERT_BITMAP, default=True): cv.boolean,
    }
)


async def to_code(config):
    var = cg.new_Pvariable(config[CONF_ID])
    cg.add(var.set_model(config[CONF_MODEL]))
    cg.add(var.set_invert_bitmap(config[CONF_INVERT_BITMAP]))
