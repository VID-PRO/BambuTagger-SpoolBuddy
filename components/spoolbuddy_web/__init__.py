"""ESPHome component: embedded web UI for BambuTagger-SpoolBuddy.

Serves a React/Vite SPA (gzip-compressed assets) and a small JSON API on the
shared ESPHome web server (port 80). All state access and actions are executed
on the ESPHome main loop, so the component can safely call into
BambuddyAPIComponent without blocking the HTTP server task.
"""

import esphome.codegen as cg
import esphome.config_validation as cv
from esphome.const import CONF_ID

CODEOWNERS = ["@VID-PRO"]
DEPENDENCIES = ["web_server_base", "wifi", "bambuddy_api"]
AUTO_LOAD = []

spoolbuddy_web_ns = cg.esphome_ns.namespace("spoolbuddy_web")
SpoolBuddyWeb = spoolbuddy_web_ns.class_("SpoolBuddyWeb", cg.Component)

bambuddy_api_ns = cg.esphome_ns.namespace("bambuddy_api")
BambuddyAPIComponent = bambuddy_api_ns.class_("BambuddyAPIComponent")

CONF_BAMBUDDY_API_ID = "bambuddy_api_id"
CONF_DEFAULT_TIMEZONE = "default_timezone"

CONFIG_SCHEMA = cv.Schema(
    {
        cv.GenerateID(): cv.declare_id(SpoolBuddyWeb),
        cv.Required(CONF_BAMBUDDY_API_ID): cv.use_id(BambuddyAPIComponent),
        cv.Optional(CONF_DEFAULT_TIMEZONE, default="Europe/Berlin"): cv.string,
    }
).extend(cv.COMPONENT_SCHEMA)


async def to_code(config):
    var = cg.new_Pvariable(config[CONF_ID])
    await cg.register_component(var, config)
    api = await cg.get_variable(config[CONF_BAMBUDDY_API_ID])
    cg.add(var.set_api(api))
    cg.add(var.set_default_timezone(config[CONF_DEFAULT_TIMEZONE]))
    cg.add_define("USE_SPOOLBUDDY_WEB")
