import csv, sys

def load(p):
    with open(p) as f:
        return {r["name"]: r for r in csv.DictReader(f)}

KEYS = ["fps", "low1", "p99Ms", "maxMs", "longTasks", "longTaskMs", "longTaskMax", "links", "uploads", "gpuMs", "drawCalls", "textures", "heapMaxMB"]

def table(before, after, names):
    b, a = load(before), load(after)
    print("| scenario | " + " | ".join(KEYS) + " |")
    print("|" + "---|" * (len(KEYS) + 1))
    for n in names:
        if n not in b:
            continue
        cells = []
        for k in KEYS:
            x = b[n][k]
            y = a.get(n, {}).get(k, "")
            cells.append(f"{x} → {y}" if y != "" else x)
        print(f"| {n} | " + " | ".join(cells) + " |")

if __name__ == "__main__":
    names = sys.argv[3].split(",") if len(sys.argv) > 3 else list(load(sys.argv[1]).keys())
    table(sys.argv[1], sys.argv[2], names)
