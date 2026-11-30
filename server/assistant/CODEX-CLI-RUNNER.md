# Chạy Codex CLI trên VPS, bên ngoài container ERP

Container ERP có thể gửi yêu cầu đến một runner HTTP có xác thực để chạy Codex CLI trên VPS. Runner chỉ nhận tác vụ lập kế hoạch hoặc phân tích, luôn chạy lệnh cố định `codex exec --sandbox read-only` và chỉ đọc một thư mục mã nguồn đã cấu hình. Container ERP không thể gửi lệnh tùy ý hoặc chọn thư mục làm việc.

## Cài runner trên VPS

Dùng một tài khoản Linux riêng cho runner. Không dùng lại `/root/.local/bin/codex` và không chạy service bằng tài khoản `root`.

1. Tạo tài khoản runner và thư mục mã nguồn:

   ```sh
   useradd --create-home --shell /bin/bash igen-codex
   install -d -o igen-codex -g igen-codex -m 0750 /opt/igen-codex/source
   ```

2. Tạo bản sao mã nguồn sạch từ checkout trên VPS. Thay `/path/to/host/checkout` bằng đường dẫn đến repository trên VPS. `git archive` chỉ đưa vào các file đã commit nên sẽ không sao chép file `.env` chưa được theo dõi bởi Git:

   ```sh
   git -C /path/to/host/checkout archive HEAD | tar -x -C /opt/igen-codex/source
   chown -R root:igen-codex /opt/igen-codex/source
   chmod -R u=rwX,g=rX,o= /opt/igen-codex/source
   ```

   Cập nhật bản sao này sau mỗi lần triển khai thay đổi mã nguồn. Không để thông tin đăng nhập, file `.env`, dữ liệu production hoặc cấu hình MCP trong thư mục runner đọc được.

3. Cài và đăng nhập Codex CLI bằng chính tài khoản `igen-codex`. Binary `/root/.local/bin/codex` và phiên đăng nhập của `root` nằm trong thư mục riêng của `root`, vì vậy service `igen-codex` không nên dùng trực tiếp chúng.

   Cài Codex CLI bằng bộ cài chính thức. Cách này tải binary vào thư mục riêng của `igen-codex` và không cần `npm`:

   ```sh
   cd /tmp
   sudo -u igen-codex -H bash -lc 'cd "$HOME" && set -o pipefail && curl -fsSL https://chatgpt.com/codex/install.sh | sh'
   ```

   Nếu VPS chưa có `curl`, dùng `wget`:

   ```sh
   cd /tmp
   sudo -u igen-codex -H bash -lc 'cd "$HOME" && set -o pipefail && wget -qO- https://chatgpt.com/codex/install.sh | sh'
   ```

   Chạy các lệnh này từ `/tmp` hoặc thư mục khác mà `igen-codex` có thể truy cập. Không chạy chúng khi thư mục hiện tại là `/root`; nếu thấy `find: Failed to restore initial working directory: /root: Permission denied`, đổi sang `/tmp` rồi chạy lại.

   Kiểm tra binary được cài đúng tài khoản. Bộ cài mặc định đặt binary tại `/home/igen-codex/.local/bin/codex`:

   ```sh
   sudo -u igen-codex -H bash -lc '"$HOME/.local/bin/codex" --version'
   ```

   VPS thường không có trình duyệt đồ họa, nên đăng nhập bằng mã thiết bị:

   ```sh
   sudo -u igen-codex -H bash -lc 'CODEX_HOME="$HOME/.codex" "$HOME/.local/bin/codex" login --device-auth'
   ```

   Lệnh sẽ hiện mã và địa chỉ đăng nhập. Mở địa chỉ đó trên máy tính của bạn, đăng nhập tài khoản ChatGPT cần dùng và nhập mã. Không gửi mã này cho người khác. Nếu CLI báo chưa bật đăng nhập bằng mã thiết bị, hãy bật tùy chọn Codex device code trong phần cài đặt bảo mật ChatGPT rồi chạy lại lệnh.

   Xác nhận phiên đăng nhập đã được lưu cho `igen-codex`:

   ```sh
   sudo -u igen-codex -H bash -lc 'CODEX_HOME="$HOME/.codex" "$HOME/.local/bin/codex" login status'
   ```

   Sao chép runner từ checkout trên VPS vào vị trí cố định và chỉ cấp quyền đọc cho tài khoản service:

   ```sh
   install -o root -g igen-codex -m 0640 /path/to/host/checkout/server/assistant/codex-cli-runner.mjs /opt/igen-codex/codex-cli-runner.mjs
   ```

   Trong file cấu hình ở bước 5, đặt `CODEX_RUNNER_BIN=/home/igen-codex/.local/bin/codex` và `CODEX_HOME=/home/igen-codex/.codex`. Không sao chép file đăng nhập từ `/root/.codex` sang tài khoản service; lệnh đăng nhập phía trên đã tạo phiên riêng cho `igen-codex`.

4. Tìm địa chỉ gateway từ Docker đến máy chủ. Cho runner lắng nghe tại địa chỉ này để cổng dịch vụ không mở trên giao diện mạng công khai của VPS:

   ```sh
   docker network inspect bridge --format '{{(index .IPAM.Config 0).Gateway}}'
   ```

5. Tạo một mật khẩu ngẫu nhiên để container ERP xác thực với runner trên VPS. Giá trị này gọi là token. Lưu cùng một token ở hai nơi: `CODEX_RUNNER_TOKEN` trên VPS và `ASSISTANT_CODEX_CLI_RUNNER_TOKEN` trong cấu hình staging của GitHub. Không commit token lên Git hoặc gửi token trong cuộc trò chuyện.

   Tạo token trên VPS:

   ```sh
   openssl rand -hex 32
   ```

   Lệnh in ra một chuỗi dài. Giữ lại chuỗi này để nhập vào file runner và GitHub ở bước dưới. Không chia sẻ token.

   Tạo file cấu hình riêng cho runner, chỉ cho `root` đọc và sửa:

   ```sh
   sudo install -o root -g root -m 0600 /dev/null /etc/igen-codex-runner.env
   umask 077
   cat > /etc/igen-codex-runner.env
   ```

   Sau lệnh `cat`, terminal sẽ chờ bạn nhập nội dung. Dán các dòng sau, thay `<docker-host-gateway-ip>` bằng kết quả lệnh ở bước 4 và `<paste-token-here>` bằng token vừa tạo. Khi dán xong, nhấn `Ctrl+D` để kết thúc nhập và lưu file:

   ```dotenv
   CODEX_RUNNER_HOST=<docker-host-gateway-ip>
   CODEX_RUNNER_PORT=8787
   CODEX_RUNNER_TOKEN=<paste-token-here>
   CODEX_RUNNER_BIN=/home/igen-codex/.local/bin/codex
   CODEX_RUNNER_CWD=/opt/igen-codex/source
   CODEX_RUNNER_MODEL=
   CODEX_RUNNER_TIMEOUT_MS=90000
   CODEX_RUNNER_MAX_CONCURRENCY=2
   CODEX_HOME=/home/igen-codex/.codex
   ```

   Kiểm tra file có quyền `600`:

   ```sh
   sudo stat -c '%a %U:%G %n' /etc/igen-codex-runner.env
   ```

   Kết quả cần có `600 root:root /etc/igen-codex-runner.env`.

6. Runner cũng cần Node.js trên VPS để chạy file service; việc cài Codex CLI ở bước 3 không cần npm. Kiểm tra Node.js đã có chưa:

   ```sh
   node --version
   command -v node
   ```

   Nên dùng Node.js 22. Nếu VPS chưa có Node.js, hãy cài Node.js 22 theo hệ điều hành của VPS trước khi tiếp tục. Tạo file service bằng lệnh dưới đây; terminal sẽ chờ bạn dán nội dung cấu hình ở dưới:

   ```sh
   cat > /etc/systemd/system/igen-codex-runner.service
   ```

   Nếu `command -v node` trả về đường dẫn khác `/usr/bin/node`, hãy thay đường dẫn đó trong `ExecStart`. Dán toàn bộ phần `[Unit]` đến `[Install]`, rồi nhấn `Ctrl+D` để lưu:

   ```ini
   [Unit]
   Description=Codex runner chỉ đọc cho iGen ERP
   After=network.target docker.service

   [Service]
   Type=simple
   User=igen-codex
   Group=igen-codex
   Environment=HOME=/home/igen-codex
   EnvironmentFile=/etc/igen-codex-runner.env
   WorkingDirectory=/opt/igen-codex/source
   ExecStart=/usr/bin/node /opt/igen-codex/codex-cli-runner.mjs
   Restart=on-failure
   RestartSec=3
   NoNewPrivileges=true
   PrivateTmp=true
   ProtectSystem=strict
   ReadOnlyPaths=/opt/igen-codex/source
   ReadWritePaths=/home/igen-codex/.codex /tmp

   [Install]
   WantedBy=multi-user.target
   ```

   Nạp lại cấu hình systemd, bật và khởi chạy service:

   ```sh
   systemctl daemon-reload
   systemctl enable --now igen-codex-runner
   systemctl status igen-codex-runner
   ```

## Cấu hình ứng dụng staging

Trong GitHub, mở **Settings → Secrets and variables → Actions → `ENV_FILE` → Edit**. Đây là file cấu hình đầy đủ của ứng dụng: giữ nguyên các dòng đang có, chỉ thêm hoặc cập nhật các dòng dưới đây. Giá trị `ASSISTANT_CODEX_CLI_RUNNER_TOKEN` phải giống hệt `CODEX_RUNNER_TOKEN` đã lưu trên VPS:

```dotenv
ASSISTANT_PLANNER_PROVIDER=codex-cli
ASSISTANT_CODEX_CLI_RUNNER_URL=http://host.docker.internal:8787
ASSISTANT_CODEX_CLI_RUNNER_TOKEN=<generated-token>
ASSISTANT_CODEX_CLI_TIMEOUT_MS=90000
ASSISTANT_CODEX_CLI_MAX_CONCURRENCY=2
```

Docker Compose đã ánh xạ `host.docker.internal` đến gateway của máy chủ. Khi dùng runner, container ứng dụng không cần cấu hình `ASSISTANT_CODEX_CLI_BIN` hoặc `ASSISTANT_CODEX_CLI_CWD`; hai giá trị này được cấu hình trên runner của VPS.

Sau khi triển khai lại, kiểm tra kết nối từ container staging:

```sh
docker exec igen-erp-staging node -e 'fetch("http://host.docker.internal:8787/healthz").then(async r => { console.log(r.status, await r.text()); process.exitCode = r.ok ? 0 : 1 }).catch(e => { console.error(e.message); process.exitCode = 1 })'
```

Kết quả mong đợi: `200 {"ok":true}`. Endpoint kiểm tra tình trạng không yêu cầu thông tin xác thực và không nhận nội dung yêu cầu; endpoint chạy tác vụ yêu cầu bearer token dùng chung.
