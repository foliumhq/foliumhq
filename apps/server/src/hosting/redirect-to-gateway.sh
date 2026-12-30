set -eu
rule="PREROUTING -p tcp --dport 5432 -j REDIRECT --to-ports 6432"
iptables -t nat -C $rule 2>/dev/null || iptables -t nat -A $rule
