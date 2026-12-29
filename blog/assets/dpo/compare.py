"""Two finite examples for reading the DPO paper. Only Python's standard library.
D = DPO summary, P = PPO summary, R = shared reference summary.
Each ordering is strict, from most preferred to least preferred.
These are constructed examples, not observations from the paper.
"""
from math import exp, isclose, log, log1p


def rankings(extra):
    """Keep D > R on 61 prompts and P > R on 57. Vary only D vs P."""
    assert 0 <= extra <= 96
    for i in range(57):
        yield "DPR" if i < extra else "PDR"
    for _ in range(4):
        yield "DRP"
    for i in range(57, 96):
        yield "RDP" if i < extra else "RPD"


def win_counts(extra):
    orders = tuple(rankings(extra))
    assert len(orders) == 100 and all(sorted(s) == list("DPR") for s in orders)

    def wins(a, b):
        return sum(s.index(a) < s.index(b) for s in orders)

    return wins("D", "R"), wins("P", "R"), wins("D", "P")


def pair_loss_and_kl(pi, ref=(.30, .50, .20), beta=1):
    """One labelled pair (first > second), plus a third, unlabelled outcome."""
    assert all(p > 0 for p in pi) and isclose(sum(pi), 1)
    ratios = [log(p / q) for p, q in zip(pi, ref)]
    loss = log1p(exp(-beta * (ratios[0] - ratios[1])))
    kl = sum(p * d for p, d in zip(pi, ratios))
    return loss, kl


def main():
    for k in range(97):
        assert win_counts(k) == (61, 57, 4 + k)
    print("D>R, P>R, D>P (out of 100)")
    for k in (0, 46, 96):
        print(*win_counts(k))
    a = pair_loss_and_kl((.50, .30, .20))
    b = pair_loss_and_kl((.25, .15, .60))
    assert isclose(a[0], b[0]) and a[1] < b[1]
    for tag, (loss, kl) in zip("AB", (a, b)):
        print(f"{tag}  DPO loss = {loss:.6f}  KL = {kl:.6f} nats")


if __name__ == "__main__":
    main()
