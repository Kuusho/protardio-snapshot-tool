
import csv
import os
import math
import json

def calculate_gini(balances):
    if not balances:
        return 0.0
    sorted_balances = sorted(balances)
    n = len(balances)
    cum_wealth = sum((i + 1) * val for i, val in enumerate(sorted_balances))
    sum_wealth = sum(sorted_balances)
    if sum_wealth == 0:
        return 0.0
    # Gini formula
    return (2 * cum_wealth) / (n * sum_wealth) - (n + 1) / n

def generate_ascii_chart(labels, counts):
    max_count = max(counts) if counts else 1
    chart_width = 40
    print("\nASCII Chart:")
    for label, count in zip(labels, counts):
        bar_len = int((count / max_count) * chart_width)
        bar = '█' * bar_len
        print(f"{label:>8} | {bar} ({count})")

def generate_html_report(output_dir, labels, counts, stats, top_holders):
    html_content = f"""
<!DOCTYPE html>
<html>
<head>
    <title>Protardio Holder Distribution</title>
    <script src="https://cdn.jsdelivr.net/npm/chart.js"></script>
    <style>
        body {{ font-family: sans-serif; padding: 20px; background: #f4f4f9; }}
        .container {{ max-width: 800px; margin: 0 auto; background: white; padding: 20px; border-radius: 8px; box-shadow: 0 2px 10px rgba(0,0,0,0.1); }}
        h1 {{ text-align: center; color: #333; }}
        .stats-grid {{ display: grid; grid-template-columns: repeat(2, 1fr); gap: 15px; margin: 20px 0; }}
        .stat-box {{ background: #f8f9fa; padding: 15px; border-radius: 6px; text-align: center; }}
        .stat-value {{ font-size: 24px; font-weight: bold; color: #2c3e50; }}
        .stat-label {{ color: #7f8c8d; font-size: 14px; }}
        table {{ width: 100%; border-collapse: collapse; margin-top: 20px; }}
        th, td {{ padding: 10px; text-align: left; border-bottom: 1px solid #eee; }}
        th {{ background-color: #f8f9fa; }}
    </style>
</head>
<body>
    <div class="container">
        <h1>Protardio Holder Analysis</h1>
        
        <div class="stats-grid">
            <div class="stat-box">
                <div class="stat-value">{stats['total_holders']}</div>
                <div class="stat-label">Total Holders >= 5</div>
            </div>
            <div class="stat-box">
                <div class="stat-value">{stats['total_tokens']:,}</div>
                <div class="stat-label">Total Tokens Held</div>
            </div>
            <div class="stat-box">
                <div class="stat-value">{stats['gini']:.4f}</div>
                <div class="stat-label">Gini Coefficient</div>
            </div>
            <div class="stat-box">
                <div class="stat-value">{stats['mean_balance']:.2f}</div>
                <div class="stat-label">Mean Balance</div>
            </div>
        </div>

        <canvas id="distributionChart"></canvas>

        <h2>Top 10 Holders</h2>
        <table>
            <thead><tr><th>Rank</th><th>Address</th><th>Balance</th></tr></thead>
            <tbody>
                {''.join(f"<tr><td>{i+1}</td><td>{h['address']}</td><td>{h['balance']}</td></tr>" for i, h in enumerate(top_holders))}
            </tbody>
        </table>
    </div>

    <script>
        const ctx = document.getElementById('distributionChart').getContext('2d');
        new Chart(ctx, {{
            type: 'bar',
            data: {{
                labels: {json.dumps(labels)},
                datasets: [{{
                    label: 'Number of Holders',
                    data: {json.dumps(counts)},
                    backgroundColor: [
                        'rgba(54, 162, 235, 0.6)',
                        'rgba(153, 102, 255, 0.6)',
                        'rgba(255, 159, 64, 0.6)',
                        'rgba(75, 192, 192, 0.6)'
                    ],
                    borderColor: [
                        'rgba(54, 162, 235, 1)',
                        'rgba(153, 102, 255, 1)',
                        'rgba(255, 159, 64, 1)',
                        'rgba(75, 192, 192, 1)'
                    ],
                    borderWidth: 1
                }}]
            }},
            options: {{
                responsive: true,
                plugins: {{
                    legend: {{ display: false }},
                    title: {{ display: true, text: 'Holder Distribution by Range' }}
                }},
                scales: {{
                    y: {{ beginAtZero: true }}
                }}
            }}
        }});
    </script>
</body>
</html>
    """
    path = os.path.join(output_dir, 'distribution_report.html')
    with open(path, 'w') as f:
        f.write(html_content)
    print(f"\nGenerated HTML report: {path}")

def analyze_holders(csv_path, output_dir):
    print(f"Loading data from {csv_path}...")
    holders = []
    try:
        with open(csv_path, 'r') as f:
            reader = csv.DictReader(f)
            for row in reader:
                try:
                    balance = float(row['balance']) # or int
                    if balance >= 5:
                        holders.append({'address': row['address'], 'balance': balance})
                except ValueError:
                    continue
    except FileNotFoundError:
        print(f"Error: File not found at {csv_path}")
        return

    if not holders:
        print("No holders found.")
        return

    # Basic Stats
    balances = [h['balance'] for h in holders]
    total_holders = len(balances)
    total_tokens = sum(balances)
    mean_bal = total_tokens / total_holders
    max_bal = max(balances)
    sorted_bals = sorted(balances)
    median_bal = sorted_bals[total_holders // 2]
    gini = calculate_gini(balances)

    print("-" * 40)
    print(f"Total Holders (>= 5 tokens): {total_holders}")
    print(f"Total Tokens Held: {total_tokens}")
    print(f"Max Balance: {max_bal}")
    print(f"Mean Balance: {mean_bal:.2f}")
    print(f"Median Balance: {median_bal}")
    print(f"Gini Coefficient: {gini:.4f}")
    print("-" * 40)

    # Binning
    # Bins: 5-10, 10-15, 15-25, >25
    # Logic: [5, 10), [10, 15), [15, 25), [25, inf)
    
    bins = {
        '5-10': 0,
        '10-15': 0,
        '15-25': 0,
        '>25': 0
    }
    
    bin_labels = ['5-10', '10-15', '15-25', '>25']
    
    for h in holders:
        b = h['balance']
        if 5 <= b < 10:
            bins['5-10'] += 1
        elif 10 <= b < 15:
            bins['10-15'] += 1
        elif 15 <= b < 25:
            bins['15-25'] += 1
        elif b >= 25:
            bins['>25'] += 1

    print("\nDistribution Analysis:")
    for label in bin_labels:
        count = bins[label]
        pct = (count / total_holders) * 100
        print(f"  {label:<6}: {count:>4} ({pct:.1f}%)")

    generate_ascii_chart(bin_labels, [bins[l] for l in bin_labels])

    # Top 10
    top_10 = sorted(holders, key=lambda x: x['balance'], reverse=True)[:10]
    print("\nTop 10 Holders:")
    for i, h in enumerate(top_10):
        print(f"  {i+1}. {h['address']} ({int(h['balance'])})")

    # Generate HTML
    stats = {
        'total_holders': total_holders,
        'total_tokens': total_tokens,
        'gini': gini,
        'mean_balance': mean_bal
    }
    generate_html_report(output_dir, bin_labels, [bins[l] for l in bin_labels], stats, top_10)

if __name__ == "__main__":
    csv_file = os.path.join("output", "protardio-5-plus.csv")
    if not os.path.exists("analysis"):
        os.makedirs("analysis")
        
    analyze_holders(csv_file, "analysis")
