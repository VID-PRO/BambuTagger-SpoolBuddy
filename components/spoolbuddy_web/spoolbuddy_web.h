#pragma once

#include <string>

#include "esphome/core/component.h"
#include "esphome/components/web_server_base/web_server_base.h"
#include "../bambuddy_api/bambuddy_api.h"

namespace esphome {
namespace spoolbuddy_web {

class SpoolBuddyWeb : public Component, public AsyncWebHandler {
 public:
  void setup() override;
  void loop() override;
  void dump_config() override;
  float get_setup_priority() const override { return setup_priority::LATE; }

  void set_api(bambuddy_api::BambuddyAPIComponent *api) { api_ = api; }

  // Runtime network hostname (persisted in NVS, defaults to esphome: name).
  const std::string &get_hostname() const { return hostname_; }
  bool configure_hostname(const std::string &hostname, std::string &error);

  // AsyncWebHandler
  bool canHandle(AsyncWebServerRequest *request) const override;
  void handleRequest(AsyncWebServerRequest *request) override;
  void handleBody(AsyncWebServerRequest *request, uint8_t *data, size_t len, size_t index, size_t total) override;

 protected:
  void finish_request_(int code, std::string content_type, std::string body);
  void send_json_(AsyncWebServerRequest *request, int code, const std::string &body);
  void handle_api_(AsyncWebServerRequest *request, const std::string &path, const std::string &query,
                   uint32_t timeout_ms = 8000);
  void serve_asset_(AsyncWebServerRequest *request, const std::string &path);
  // Run on the main loop (the httpd task's 4.5 KB stack is too small for
  // DNS/TLS and crashed the device on the GitHub release check).
  void handle_ota_check_();
  // The download/flash work runs in a dedicated task: it must not block the
  // main loop (task WDT) and needs more stack than the httpd task has.
  void handle_ota_github_request_(AsyncWebServerRequest *request);

  // Runs on the main loop.
  void process_pending_();
  bool handle_action_(const std::string &path, const std::string &body, std::string &error);
  void build_meta_json_(std::string &out);
  void build_status_json_(std::string &out);
  void build_inventory_json_(std::string &out);
  void apply_hostname_();

  bambuddy_api::BambuddyAPIComponent *api_{nullptr};
  web_server_base::WebServerBase *base_{nullptr};

  SemaphoreHandle_t request_sem_{nullptr};
  SemaphoreHandle_t response_sem_{nullptr};
  std::string pending_path_;
  std::string pending_body_;
  std::string pending_query_;
  int response_code_{200};
  std::string response_body_;
  volatile bool reboot_pending_{false};
  volatile uint32_t reboot_at_ms_{0};
  uint32_t last_wifi_sync_ms_{0};
  std::string hostname_;
  bool hostname_mdns_ok_{false};
};

}  // namespace spoolbuddy_web
}  // namespace esphome
