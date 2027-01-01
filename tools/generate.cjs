// Six synthetic services. Write only to a new folder to keep real projects safe.
const fs = require('node:fs')
const path = require('node:path')
const clients = {
  billing: `import requests
def unknown_contract():
    return requests.delete("https://orders/v1/items/1", timeout=1)`,
  catalog: `import requests
def external():
    return requests.get("https://outside.invalid/v1/items/0", timeout=1)`,
  events: `import websockets
def follow(uri):
    return websockets.connect(uri)`,
  gateway: `import requests as rq
import httpx
import websockets
CATALOG = "https://catalog:8443"
def products():
    return rq.get(CATALOG + "/v1/items/0?limit=1", timeout=5)

def submit(data):
    return httpx.post(
        "http://orders/v1/items/1",
        json=data, timeout=5
    )

async def updates():
    async with websockets.connect("wss://events/stream") as ws:
        return await ws.recv()

def by_url(url):
    return rq.get(url, timeout=5)`,
  orders: `from requests import post as send
from httpx import get
def charge(data):
    return send("https://billing/v1/items/0", json=data, timeout=2)

def status():
    return get("http://stock/v1/items/4", timeout=2)`,
  stock: `import websockets as ws
async def subscribe():
    async with ws.connect("ws://events/stream") as stream:
        return await stream.recv()`,
}

function generate(root) {
  fs.mkdirSync(root)
  for (const [service, client] of Object.entries(clients)) {
    const dir = path.join(root, service)
    const write = (p, body) => fs.writeFileSync(path.join(dir, p), body)
    for (const layer of ['routes', 'services', 'repositories', 'models']) {
      fs.mkdirSync(path.join(dir, layer), {recursive: true})
    }
    write('__init__.py', `"""Local ${service} API package."""\n`)
    write('settings.py', `SERVICE = "${service}"\n`)
    write('clients.py', client + `

# requests.get("http://orders/v1/items/0")
EXAMPLE = 'websockets.connect("ws://events/stream")'
def local_lookup(cache):
    return cache.get("http://catalog/v1/items/0")
`)
    let app = 'from fastapi import FastAPI, WebSocket\nfrom .settings import SERVICE\nfrom . import clients\n'
    const method = ['orders', 'billing'].includes(service) ? 'post' : 'get'
    for (let i = 0; i < 49; i++) {
      const key = 'item' + String(i).padStart(2, '0')
      app += `from .routes.${key} import router as r${i}\n`
      write(`routes/${key}.py`, `from fastapi import APIRouter
from ..services.${key} import load
router = APIRouter(prefix="/items")

@router.${method}("/${i}")
def endpoint_${i}():
    return load(${i})
`)
      write(`services/${key}.py`, `from ..repositories.${key} import find
from ..models.${key} import Item
def load(number: int) -> Item:
    record = find(number)
    return Item(**record)

def label(number: int) -> str:
    return load(number).display()
`)
      write(`repositories/${key}.py`, `from ..models.${key} import Item
def find(number: int) -> dict:
    return {"number": number, "name": "${service}-${key}"}

def store(item: Item) -> dict:
    return vars(item)
`)
      write(`models/${key}.py`, `from dataclasses import dataclass

@dataclass
class Item:
    number: int
    name: str
    def display(self) -> str:
        return f"${service} / {self.name} ({self.number})"
`)
    }
    app += '\napp = FastAPI(title=SERVICE)\n'
    for (let i = 0; i < 49; i++) app += `app.include_router(r${i}, prefix="/v1")\n`
    if (service === 'events') app += `
@app.websocket("/stream")
async def subscribe(socket: WebSocket):
    await socket.accept()
    await socket.send_text("ready")
    await socket.close()
`
    write('app.py', app)
  }
}
module.exports = generate
if (require.main === module) generate(process.argv[2])
