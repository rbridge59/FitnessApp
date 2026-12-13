# Hosting on Proxmox with a Cloudflare Tunnel

Result: the app at `https://fitness.russellbridge.co.uk`, served from your Proxmox server, with HTTPS from Cloudflare and no ports opened on your router. Chrome needs HTTPS for Bluetooth, which the tunnel provides.

## 1. Create a container on Proxmox
1. Download a template: select your storage (e.g. `local`) → **CT Templates** → **Templates** → `debian-12-standard` (or 13).
2. **Create CT**: hostname `fitness`, set a root password, template as above, disk 8 GB, 1 core, 1024 MB RAM, network `vmbr0` with DHCP.
3. Before starting it: the container → **Options → Features** → tick **nesting** (and **keyctl**). Docker needs these in an unprivileged LXC.
4. Start it and open its **Console**, logged in as root.

## 2. Get the code onto it
The repo is private, so create a read-only token: GitHub → Settings → Developer settings → **Fine-grained tokens** → Generate, repository access: only `FitnessApp`, permissions: Contents **Read-only**. Then in the console:

```bash
apt-get update && apt-get install -y git curl
git clone https://<YOUR_GITHUB_USERNAME>:<TOKEN>@github.com/rbridge59/FitnessApp.git /opt/fitness-app
```

## 3. Create the Cloudflare Tunnel
1. In Cloudflare, open **Zero Trust** → **Networks → Tunnels** → **Create a tunnel** → **Cloudflared**, name it `fitness`.
2. On the install screen, copy the long **token** (the part after `--token`). You don't need to run their install command.
3. Next, **Public hostname**: subdomain `fitness`, domain `russellbridge.co.uk`, service type **HTTP**, URL `app:80`. Save.
   Cloudflare creates the DNS record itself. If you already added a `fitness` CNAME for Netlify, delete that record first.

## 4. Start it
```bash
bash /opt/fitness-app/deploy/install.sh
```
It installs Docker, asks for the tunnel token once, builds the app and starts it. After a minute or two, open `https://fitness.russellbridge.co.uk` in Chrome.

## Updating
When there's a new version on GitHub:
```bash
/opt/fitness-app/deploy/update.sh
```

## Optional: keep it private
The page is public by default. It holds no personal data yet (rides stay in your browser), but before health data is added, put it behind **Cloudflare Access**: Zero Trust → **Access → Applications → Add** → Self-hosted, domain `fitness.russellbridge.co.uk`, policy "Allow" with your email. You then sign in with a one-time code.
