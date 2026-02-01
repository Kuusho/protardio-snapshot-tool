
import csv
import math
import datetime
import os

# Configuration
INPUT_DIR = './output/analytics'
OUTPUT_DIR = './output/analytics/images'

if not os.path.exists(OUTPUT_DIR):
    os.makedirs(OUTPUT_DIR)

# --- SVG Helper Functions ---

def create_svg_chart(width, height, title):
    return [
        f'<svg width="{width}" height="{height}" xmlns="http://www.w3.org/2000/svg" style="background-color: white; font-family: sans-serif;">',
        f'<rect width="100%" height="100%" fill="#f8f9fa"/>',
        f'<text x="{width/2}" y="30" text-anchor="middle" font-size="20" font-weight="bold" fill="#333">{title}</text>'
    ]

def close_svg(svg_lines):
    svg_lines.append('</svg>')
    return '\n'.join(svg_lines)

def draw_axis(svg_lines, x_start, y_start, x_end, y_end, labels, axis='x', width=0, height=0):
    # Draw line
    svg_lines.append(f'<line x1="{x_start}" y1="{y_start}" x2="{x_end}" y2="{y_end}" stroke="#666" stroke-width="2"/>')
    
    # Draw ticks and labels
    if axis == 'x':
        step = (x_end - x_start) / (len(labels) - 1) if len(labels) > 1 else 0
        for i, label in enumerate(labels):
            x = x_start + i * step
            svg_lines.append(f'<line x1="{x}" y1="{y_start}" x2="{x}" y2="{y_start+5}" stroke="#666" stroke-width="1"/>')
            # Rotate labels if too many
            if len(labels) > 10:
                 svg_lines.append(f'<text x="{x}" y="{y_start+20}" text-anchor="end" font-size="10" transform="rotate(-45, {x}, {y_start+20})">{label}</text>')
            else:
                 svg_lines.append(f'<text x="{x}" y="{y_start+20}" text-anchor="middle" font-size="10">{label}</text>')
    else:
        step = (y_start - y_end) / (len(labels) - 1) if len(labels) > 1 else 0
        for i, label in enumerate(labels):
            y = y_start - i * step
            svg_lines.append(f'<line x1="{x_start}" y1="{y}" x2="{x_start-5}" y2="{y}" stroke="#666" stroke-width="1"/>')
            svg_lines.append(f'<text x="{x_start-10}" y="{y+4}" text-anchor="end" font-size="10">{label}</text>')
            # Grid line
            svg_lines.append(f'<line x1="{x_start}" y1="{y}" x2="{width-50}" y2="{y}" stroke="#ddd" stroke-width="1" stroke-dasharray="4"/>')

def generate_colors(n):
    # Simple palette generator
    colors = ["#4e79a7", "#f28e2b", "#e15759", "#76b7b2", "#59a14f", "#edc948", "#b07aa1", "#ff9da7", "#9c755f", "#bab0ac"]
    return [colors[i % len(colors)] for i in range(n)]

# --- Charts ---

def generate_growth_chart(data):
    # Date, Count
    dates = [row['date'] for row in data]
    counts = [int(row['follower_count']) for row in data]
    
    width = 800
    height = 400
    margin_left = 60
    margin_bottom = 60
    margin_top = 50
    margin_right = 50
    
    chart_width = width - margin_left - margin_right
    chart_height = height - margin_top - margin_bottom
    
    svg = create_svg_chart(width, height, "Protardio Follower Growth")
    
    if not counts: return close_svg(svg)

    # Scales
    min_y = 0
    max_y = max(counts) * 1.1
    
    # Y Axis Labels (5 ticks)
    y_labels = [int(min_y + i * (max_y - min_y) / 4) for i in range(5)]
    draw_axis(svg, margin_left, height - margin_bottom, margin_left, margin_top, y_labels, 'y', width, height)
    
    # X Axis Labels (every 7 days or so to fit)
    step_x = max(1, len(dates) // 10)
    x_labels = [dates[i] for i in range(0, len(dates), step_x)]
    draw_axis(svg, margin_left, height - margin_bottom, width - margin_right, height - margin_bottom, x_labels, 'x')

    # Line
    points = []
    for i, count in enumerate(counts):
        x = margin_left + (i / (len(counts)-1)) * chart_width
        y = (height - margin_bottom) - (count / max_y) * chart_height
        points.append(f"{x},{y}")
    
    svg.append(f'<polyline points="{" ".join(points)}" fill="none" stroke="#4e79a7" stroke-width="3"/>')
    
    # Area under curve
    area_points = [f"{margin_left},{height - margin_bottom}"] + points + [f"{margin_left + chart_width},{height - margin_bottom}"]
    svg.append(f'<polygon points="{" ".join(area_points)}" fill="#4e79a7" fill-opacity="0.1"/>')

    return close_svg(svg)

def generate_engagement_chart(data):
    # Aggregated likes per day
    daily_likes = {}
    for row in data:
        d = row['date']
        likes = int(row['likes'])
        daily_likes[d] = daily_likes.get(d, 0) + likes
    
    sorted_dates = sorted(daily_likes.keys())
    if not sorted_dates: return ""
    
    # Fill gaps? Nah, bar chart usually fine sparse. Actually lets just plot available days.
    
    width = 800
    height = 400
    margin_left = 60
    margin_bottom = 80
    margin_top = 50
    margin_right = 50
    
    chart_width = width - margin_left - margin_right
    chart_height = height - margin_top - margin_bottom
    
    svg = create_svg_chart(width, height, "Daily Likes Volume")
    
    values = [daily_likes[d] for d in sorted_dates]
    max_val = max(values) * 1.1
    
    # Y Axis
    y_labels = [int(i * max_val / 4) for i in range(5)]
    draw_axis(svg, margin_left, height - margin_bottom, margin_left, margin_top, y_labels, 'y', width, height)
    
    # X Axis (dates)
    step_x = max(1, len(sorted_dates) // 15)
    x_labels = [sorted_dates[i] for i in range(0, len(sorted_dates), step_x)]
    # Use index-based x-drawing for bars, but labels need to match the filtered list
    # Actually draw_axis expects labels to map 0..1 range. 
    # Let's just draw labels manually or hack it.
    
    # Draw bars
    bar_width = (chart_width / len(sorted_dates)) * 0.8
    for i, d in enumerate(sorted_dates):
        val = daily_likes[d]
        h = (val / max_val) * chart_height
        x = margin_left + (i / len(sorted_dates)) * chart_width
        y = (height - margin_bottom) - h
        
        svg.append(f'<rect x="{x}" y="{y}" width="{bar_width}" height="{h}" fill="#f28e2b"/>')
        
        # Draw x labels manually for step
        if i % step_x == 0:
             svg.append(f'<text x="{x + bar_width/2}" y="{height - margin_bottom + 15}" text-anchor="end" font-size="10" transform="rotate(-45, {x + bar_width/2}, {height - margin_bottom + 15})">{d}</text>')

    return close_svg(svg)


def generate_quality_chart(data):
    # data = { "distribution": { "high": 123, "medium": 456, "low": 789 }, "avg": 0.5 }
    dist = data.get('distribution', {})
    high = dist.get('high', 0)
    medium = dist.get('medium', 0)
    low = dist.get('low', 0)
    total = high + medium + low
    
    if total == 0: return ""
    
    width = 600
    height = 400
    
    svg = create_svg_chart(width, height, "Community Quality (Neynar Score)")
    
    # Simple Bar Chart
    # X Axis: Low, Medium, High
    # Y Axis: Percent
    
    margin_left = 60
    margin_bottom = 50
    margin_top = 50
    margin_right = 50
    
    chart_width = width - margin_left - margin_right
    chart_height = height - margin_top - margin_bottom
    
    # Calculate percentages
    p_high = high / total
    p_med = medium / total
    p_low = low / total
    
    max_p = max(p_high, p_med, p_low) * 1.2
    
    # Y Axis (0% to max_p)
    draw_axis(svg, margin_left, height - margin_bottom, margin_left, margin_top, [f"{int(i*max_p*100/4)}%" for i in range(5)], 'y', width, height)
    
    # X Axis Labels
    labels = ["Low (<0.3)", "Med (0.3-0.7)", "High (>0.7)"]
    # Draw logic manually for bars
    draw_axis(svg, margin_left, height - margin_bottom, width - margin_right, height - margin_bottom, [], 'x') # Just the line
    
     # Draw bars
    bar_width = chart_width / 5
    gap = bar_width
    
    bars = [
        (p_low, "#e15759", "Low"), 
        (p_med, "#edc948", "Med"), 
        (p_high, "#59a14f", "High")
    ]
    
    for i, (val, color, label) in enumerate(bars):
        h = (val / max_p) * chart_height
        x = margin_left + gap + i * (bar_width + gap/2)
        y = (height - margin_bottom) - h
        
        svg.append(f'<rect x="{x}" y="{y}" width="{bar_width}" height="{h}" fill="{color}"/>')
        svg.append(f'<text x="{x + bar_width/2}" y="{y - 5}" text-anchor="middle" font-size="12">{int(val*100)}%</text>')
        svg.append(f'<text x="{x + bar_width/2}" y="{height - margin_bottom + 20}" text-anchor="middle" font-size="12">{label}</text>')

    # Add Average Score Text
    svg.append(f'<text x="{width-20}" y="30" text-anchor="end" font-size="14" fill="#333">Avg Score: {data.get("avg", 0):.2f}</text>')

    return close_svg(svg)

def main():
    import json
    
    # Load Growth
    growth_data = []
    try:
        with open(f'{INPUT_DIR}/growth_history.csv', 'r') as f:
            reader = csv.DictReader(f)
            growth_data = list(reader)
    except: pass
    
    # Load Casts
    casts_data = []
    try:
        with open(f'{INPUT_DIR}/all_casts_analytics.csv', 'r') as f:
            reader = csv.DictReader(f)
            casts_data = list(reader)
    except: pass

    # Load Quality
    quality_data = {}
    try: 
        with open(f'{INPUT_DIR}/quality_metrics.json', 'r') as f:
            quality_data = json.load(f)
    except: pass

    # Generate Images
    if growth_data:
        print("Generating Growth Chart...")
        with open(f'{OUTPUT_DIR}/growth_chart.svg', 'w') as f:
            f.write(generate_growth_chart(growth_data))
        
    if casts_data:
        print("Generating Engagement Chart...")
        with open(f'{OUTPUT_DIR}/engagement_chart.svg', 'w') as f:
            f.write(generate_engagement_chart(casts_data))

    if quality_data:
        print("Generating Quality Chart...")
        with open(f'{OUTPUT_DIR}/quality_chart.svg', 'w') as f:
            f.write(generate_quality_chart(quality_data))

    print("Done.")

if __name__ == "__main__":
    main()
