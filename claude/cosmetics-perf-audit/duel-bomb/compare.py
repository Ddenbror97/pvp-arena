import csv, sys
def load(p):
    with open(p) as f: return {r["name"]: r for r in csv.DictReader(f)}
K = ["fps", "low1", "p99Ms", "maxMs", "longTasks", "longTaskMs", "longTaskMax", "cpuMax", "textures"]
b, a = load(sys.argv[1]), load(sys.argv[2])
print("| scenario | " + " | ".join(K) + " |"); print("|" + "---|" * (len(K) + 1))
for n in b:
    print(f"| {n} | " + " | ".join(f"{b[n][k]} → {a.get(n, {}).get(k, '')}" for k in K) + " |")
